const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  createSessionCookieHeader,
  resolveSession
} = require("../auth");

const DAY_MS = 24 * 60 * 60 * 1000;

function createPrisma(session, updates = []) {
  return {
    session: {
      findUnique: async () => session,
      updateMany: async (args) => {
        updates.push(args);
        return { count: 1 };
      },
      delete: async () => ({})
    },
    user: {
      findUnique: async () => ({
        id: "user-1",
        status: "active",
        memberships: []
      })
    }
  };
}

test("une session active est prolongée jusqu’à 30 jours d’inactivité", async () => {
  const now = Date.now();
  const updates = [];
  const prisma = createPrisma(
    {
      id: "session-1",
      userId: "user-1",
      createdAt: new Date(now - 10 * DAY_MS),
      expiresAt: new Date(now + DAY_MS)
    },
    updates
  );

  assert.ok(await resolveSession(prisma, "token"));
  const nextExpiry = updates[0].data.expiresAt.getTime();
  assert.ok(nextExpiry >= now + 30 * DAY_MS - 1000);
  assert.ok(nextExpiry <= now + 30 * DAY_MS + 1000);
});

test("la session ne dépasse pas sa durée maximale de 90 jours", async () => {
  const now = Date.now();
  const updates = [];
  const createdAt = new Date(now - 89 * DAY_MS);
  const prisma = createPrisma(
    {
      id: "session-1",
      userId: "user-1",
      createdAt,
      expiresAt: new Date(now + 5 * 60 * 60 * 1000)
    },
    updates
  );

  assert.ok(await resolveSession(prisma, "token"));
  const nextExpiry = updates[0].data.expiresAt.getTime();
  assert.ok(nextExpiry <= createdAt.getTime() + 90 * DAY_MS);
  assert.ok(nextExpiry > now + 23 * 60 * 60 * 1000);
});

test("le cookie de session est HttpOnly et persistant pendant 30 jours", () => {
  const cookie = createSessionCookieHeader("session-token");

  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Max-Age=2592000/);
});
