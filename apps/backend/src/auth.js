const crypto = require("crypto");
const { serializeUser } = require("./utils/serializers");
const { hashPassword, isHashedPassword, verifyPassword } = require("./utils/password");

const SESSION_IDLE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE_NAME =
  process.env.NODE_ENV === "production" ? "__Host-session" : "session";

function createSessionCookieHeader(token, maxAgeSeconds = SESSION_IDLE_TTL_MS / 1000) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const maxAge = Math.max(0, Math.floor(maxAgeSeconds));
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=${maxAge}`;
}

function createSessionToken() {
  return crypto.randomBytes(32).toString("hex");
}

function hashSessionToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function resolveAuthHeader(req) {
  const authorization = String(req.headers.authorization || "");
  if (authorization.startsWith("Bearer ")) {
    return authorization.slice("Bearer ".length).trim();
  }

  const cookies = String(req.headers.cookie || "").split(";").reduce((result, part) => {
    const separator = part.indexOf("=");
    if (separator === -1) return result;
    result[part.slice(0, separator).trim()] = decodeURIComponent(part.slice(separator + 1).trim());
    return result;
  }, {});
  return cookies[SESSION_COOKIE_NAME] || "";
}

async function authenticateUser(prisma, username, password) {
  const user = await prisma.user.findFirst({
    where: {
      OR: [{ username }, { email: username }]
    }
  });

  if (user && verifyPassword(password, user.passwordHash)) {
    if (user.status !== "active") {
      return null;
    }
    if (!isHashedPassword(user.passwordHash)) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash: hashPassword(password)
        }
      });
    }

    return user;
  }

  const bootstrapUsername = process.env.USERNAME || "";
  const bootstrapPassword = process.env.PASSWORD || "";
  if (bootstrapUsername && bootstrapPassword && username === bootstrapUsername && password === bootstrapPassword) {
    const isEmail = bootstrapUsername.includes("@");
    const fallbackName = isEmail ? bootstrapUsername.split("@")[0] : bootstrapUsername;
    const fallbackEmail = isEmail ? bootstrapUsername : `${bootstrapUsername}@facturation.local`;
    const bootstrapUser = await prisma.user.findFirst({
      where: {
        OR: [{ username: bootstrapUsername }, { email: bootstrapUsername }, { email: fallbackEmail }]
      }
    });

    if (bootstrapUser) {
      return bootstrapUser;
    }

    return prisma.user.create({
      data: {
        username: bootstrapUsername,
        name: fallbackName || "admin",
        email: fallbackEmail,
        role: "admin",
        status: "active",
        passwordHash: hashPassword(bootstrapPassword)
      }
    });
  }

  return null;
}

async function loginWithCredentials(prisma, username, password) {
  const user = await authenticateUser(prisma, username, password);
  if (!user) {
    return null;
  }

  const token = createSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_IDLE_TTL_MS);
  await prisma.session.create({
    data: {
      tokenHash: hashSessionToken(token),
      userId: user.id,
      expiresAt
    }
  });

  const sessionUser = await prisma.user.findUnique({
    where: { id: user.id },
    include: {
      memberships: {
        where: { status: "active", workspace: { status: "active" } },
        include: { workspace: true },
        orderBy: { createdAt: "asc" }
      }
    }
  });

  return {
    token,
    user: serializeUser(sessionUser || user)
  };
}

async function resolveSession(prisma, token) {
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) }
  });
  if (!session) {
    return null;
  }

  const now = Date.now();
  const absoluteExpiry = session.createdAt.getTime() + SESSION_MAX_AGE_MS;
  if (now >= session.expiresAt.getTime() || now >= absoluteExpiry) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      name: true,
      email: true,
      username: true,
      role: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      memberships: {
        where: { status: "active", workspace: { status: "active" } },
        include: { workspace: true },
        orderBy: { createdAt: "asc" }
      }
    }
  });

  if (!user || user.status !== "active") {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }

  const expiresAt = new Date(
    Math.min(now + SESSION_IDLE_TTL_MS, absoluteExpiry)
  );
  if (expiresAt.getTime() > session.expiresAt.getTime() + 60_000) {
    await prisma.session.updateMany({
      where: { id: session.id, expiresAt: { lt: expiresAt } },
      data: { expiresAt }
    });
  }

  return serializeUser(user);
}

async function revokeSession(prisma, token) {
  if (token) {
    await prisma.session.deleteMany({
      where: { tokenHash: hashSessionToken(token) }
    });
  }
}

function attachUser(prisma) {
  return async (req, res, next) => {
    const authorization = String(req.headers.authorization || "");
    const usesCookie =
      !authorization.startsWith("Bearer ") &&
      String(req.headers.cookie || "")
        .split(";")
        .some((part) => part.trim().startsWith(`${SESSION_COOKIE_NAME}=`));
    const token = resolveAuthHeader(req);
    if (!token) {
      if (usesCookie) res.setHeader("Set-Cookie", createSessionCookieHeader("", 0));
      return res.status(401).json({ message: "Unauthorized" });
    }

    let user;
    try {
      user = await resolveSession(prisma, token);
    } catch (error) {
      if (["P1001", "P1002", "P2024", "P2028"].includes(error?.code)) {
        console.error("Database unavailable while resolving the session", error.meta || error.message);
        return res.status(503).json({ message: "Base de données temporairement indisponible. Réessayez dans quelques instants." });
      }
      return next(error);
    }
    if (!user) {
      if (usesCookie) res.setHeader("Set-Cookie", createSessionCookieHeader("", 0));
      return res.status(401).json({ message: "Unauthorized" });
    }

    if (usesCookie) res.setHeader("Set-Cookie", createSessionCookieHeader(token));
    req.authToken = token;
    req.user = user;
    return next();
  };
}

module.exports = {
  loginWithCredentials,
  attachUser,
  resolveSession,
  createSessionToken,
  revokeSession,
  createSessionCookieHeader
};
