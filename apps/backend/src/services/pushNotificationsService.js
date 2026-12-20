const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const ORDER_MANAGER_ROLES = new Set(["admin", "director", "order_manager"]);

async function findOrderManagerIds(prisma, workspaceId) {
  const users = await prisma.user.findMany({
    where: {
      status: "active",
      memberships: {
        some: {
          workspaceId,
          status: "active",
          workspace: { status: "active" }
        }
      }
    },
    select: {
      id: true,
      role: true,
      memberships: {
        where: { status: "active", workspace: { status: "active" } },
        select: { workspaceId: true, role: true }
      }
    }
  });

  return users
    .filter((user) => {
      const memberships = user.memberships || [];
      const membership = memberships.find((item) => item.workspaceId === workspaceId);
      if (!membership) return false;

      const role =
        memberships.length === 1 &&
        membership.role === "order_operator" &&
        user.role &&
        user.role !== "order_operator"
          ? user.role
          : membership.role;
      return ORDER_MANAGER_ROLES.has(role);
    })
    .map(({ id }) => id);
}

async function findWorkspaceUserIds(prisma, workspaceId, allowedRoles) {
  const users = await prisma.user.findMany({
    where: {
      status: "active",
      memberships: {
        some: {
          workspaceId,
          status: "active",
          workspace: { status: "active" }
        }
      }
    },
    select: {
      id: true,
      role: true,
      memberships: {
        where: { status: "active", workspace: { status: "active" } },
        select: { workspaceId: true, role: true }
      }
    }
  });

  return users.filter((user) => {
    const membership = (user.memberships || []).find((item) => item.workspaceId === workspaceId);
    if (!membership) return false;
    const role = user.memberships.length === 1 && membership.role === "order_operator" && user.role && user.role !== "order_operator"
      ? user.role
      : membership.role;
    return allowedRoles.includes(role);
  }).map(({ id }) => id);
}

async function sendPushNotificationDetailed(prisma, userId, notification, data = {}) {
  if (!userId || typeof fetch !== "function") {
    return { totalTokens: 0, sentCount: 0, errors: [] };
  }
  const tokens = await prisma.pushToken.findMany({
    where: { userId, enabled: true, user: { status: "active" } },
    select: { token: true }
  });
  if (!tokens.length) {
    return { totalTokens: 0, sentCount: 0, errors: [] };
  }

  let response;
  try {
    response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(
        tokens.map(({ token }) => ({
          to: token,
          sound: "default",
          ...notification,
          data,
          channelId: "orders",
          priority: "high"
        }))
      )
    });
  } catch (networkError) {
    const error = new Error(`Impossible de joindre Expo Push API : ${networkError.message || networkError}`);
    error.status = 502;
    throw error;
  }

  if (!response.ok) {
    const error = new Error(`Expo Push API a répondu ${response.status}.`);
    error.status = 502;
    throw error;
  }

  const payload = await response.json().catch(() => ({}));
  const tickets = Array.isArray(payload.data) ? payload.data : [];
  const invalidTokens = [];
  const errors = [];
  let sentCount = 0;

  tickets.forEach((ticket, index) => {
    if (ticket?.status === "ok") {
      sentCount += 1;
      return;
    }
    if (ticket?.status === "error") {
      const code = ticket.details?.error || "ExpoError";
      errors.push({ code, message: ticket.message || "" });
      if (code === "DeviceNotRegistered" && tokens[index]?.token) {
        invalidTokens.push(tokens[index].token);
      }
    }
  });

  if (!tickets.length && Array.isArray(payload.errors) && payload.errors.length) {
    payload.errors.forEach((item) => {
      errors.push({ code: item?.code || "ExpoError", message: item?.message || "" });
    });
  }

  if (invalidTokens.length) {
    await prisma.pushToken.updateMany({
      where: { token: { in: invalidTokens } },
      data: { enabled: false }
    });
  }

  if (errors.some((item) => item.code === "InvalidCredentials")) {
    console.error("Expo Push API rejected server FCM/APNs credentials (InvalidCredentials); push tokens left enabled.");
  }

  return { totalTokens: tokens.length, sentCount, errors };
}

async function sendPushNotification(prisma, userId, notification, data = {}) {
  const result = await sendPushNotificationDetailed(prisma, userId, notification, data);
  return result.sentCount;
}

async function sendOrderNotification(prisma, order, operatorId, notification) {
  return sendPushNotification(prisma, operatorId, notification, { type: notification.type, orderId: order.id, workspaceId: order.workspaceId || null });
}

async function sendTestPushNotification(prisma, userId) {
  return sendPushNotificationDetailed(
    prisma,
    userId,
    { title: "Test de notification", body: "Les notifications push Ozotoo fonctionnent.", type: "test_notification" },
    { type: "test_notification" }
  );
}

async function sendOrderAssignmentNotification(prisma, order, operatorId) {
  return sendOrderNotification(prisma, order, operatorId, { title: "Nouvelle commande assignée", body: `${order.number} vous a été assignée.`, type: "order_assigned" });
}

async function sendOrderResumeNotification(prisma, order, operatorId, reason = "") {
  const suffix = reason ? ` Motif : ${reason}` : "";
  return sendOrderNotification(prisma, order, operatorId, { title: "Commande débloquée", body: `${order.number} peut reprendre la production.${suffix}`, type: "order_resumed" });
}

async function sendOrderStatusNotification(prisma, order, userId, action, label) {
  if (!userId) return;
  return sendOrderNotification(prisma, order, userId, { title: `Commande ${label.toLowerCase()}`, body: `${order.number} est maintenant ${label.toLowerCase()}.`, type: `order_${action}` });
}

async function sendOrderManagerStatusNotification(prisma, order, action, label, fallbackUserId = null) {
  const managerIds = new Set(fallbackUserId ? [fallbackUserId] : []);
  if (order.workspaceId) {
    const workspaceManagerIds = await findOrderManagerIds(prisma, order.workspaceId);
    workspaceManagerIds.forEach((id) => managerIds.add(id));
  }
  await Promise.all([...managerIds].map((userId) => sendOrderStatusNotification(prisma, order, userId, action, label)));
}

async function sendNewOrderNotification(prisma, order, excludedUserId = null) {
  if (!order.workspaceId) return;
  const managerIds = await findOrderManagerIds(prisma, order.workspaceId);
  await Promise.all(managerIds.filter((id) => id !== excludedUserId).map((id) => sendOrderNotification(prisma, order, id, {
    title: "Nouvelle commande",
    body: `${order.number} vient d’être créée.`,
    type: "order_created"
  })));
}

async function sendWorkspaceNotification(prisma, workspaceId, allowedRoles, notification, data = {}, excludedUserId = null) {
  if (!workspaceId) return;
  const userIds = await findWorkspaceUserIds(prisma, workspaceId, allowedRoles);
  await Promise.all(userIds.filter((userId) => userId !== excludedUserId).map((userId) => sendPushNotification(prisma, userId, notification, data)));
}

async function sendNeedRequestSubmittedNotification(prisma, needRequest, excludedUserId = null) {
  return sendWorkspaceNotification(
    prisma,
    needRequest.workspaceId,
    ["admin", "director"],
    { title: "État de besoins soumis", body: `${needRequest.number} a été soumis pour validation.`, type: "need_request_submitted" },
    { type: "need_request_submitted", needRequestId: needRequest.id, workspaceId: needRequest.workspaceId || null },
    excludedUserId
  );
}

async function sendCashSessionNotification(prisma, session, action, excludedUserId = null) {
  const label = action === "opened" ? "ouverte" : "fermée";
  const date = session.businessDate instanceof Date
    ? session.businessDate.toISOString().slice(0, 10)
    : session.businessDate || "la journée";
  const balances = action === "closed" && session.closingBalances
    ? ` · ${Object.entries(session.closingBalances).map(([currency, amount]) => `${currency} ${Number(amount || 0).toLocaleString("fr-FR")}`).join(" · ")}`
    : ` en ${session.currency || "USD"}`;
  return sendWorkspaceNotification(
    prisma,
    session.workspaceId,
    ["admin", "director", "cashier"],
    { title: `Session de caisse ${label}`, body: `La caisse du ${date} a été ${label}.${balances}`, type: `cash_session_${action}` },
    { type: `cash_session_${action}`, sessionId: session.id, workspaceId: session.workspaceId || null },
    excludedUserId
  );
}

module.exports = { sendOrderAssignmentNotification, sendOrderResumeNotification, sendOrderStatusNotification, sendOrderManagerStatusNotification, sendNewOrderNotification, sendNeedRequestSubmittedNotification, sendCashSessionNotification, sendTestPushNotification };
