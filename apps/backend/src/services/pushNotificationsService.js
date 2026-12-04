const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

async function sendPushNotification(prisma, userId, notification, data = {}) {
  if (!userId || typeof fetch !== "function") return 0;
  const tokens = await prisma.pushToken.findMany({ where: { userId, enabled: true }, select: { token: true } });
  if (!tokens.length) return 0;
  const response = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(tokens.map(({ token }) => ({ to: token, sound: "default", ...notification, data, channelId: "orders", priority: "high" })))
  });
  if (!response.ok) throw new Error(`Expo Push API a répondu ${response.status}.`);
  const payload = await response.json().catch(() => ({}));
  const invalidTokens = (payload.data || []).map((ticket, index) => ticket?.status === "error" && ["DeviceNotRegistered", "InvalidCredentials"].includes(ticket.details?.error) ? tokens[index]?.token : null).filter(Boolean);
  if (invalidTokens.length) await prisma.pushToken.updateMany({ where: { token: { in: invalidTokens } }, data: { enabled: false } });
  return tokens.length;
}

async function sendOrderNotification(prisma, order, operatorId, notification) {
  return sendPushNotification(prisma, operatorId, notification, { type: notification.type, orderId: order.id });
}

async function sendTestPushNotification(prisma, userId) {
  return sendPushNotification(prisma, userId, { title: "Test de notification", body: "Les notifications push Ozotoo fonctionnent.", type: "test_notification" }, { type: "test_notification" });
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
    const managers = await prisma.user.findMany({
      where: { memberships: { some: { workspaceId: order.workspaceId, status: "active", role: { in: ["admin", "director", "order_manager"] } } } },
      select: { id: true }
    });
    managers.forEach(({ id }) => managerIds.add(id));
  }
  await Promise.all([...managerIds].map((userId) => sendOrderStatusNotification(prisma, order, userId, action, label)));
}

async function sendNewOrderNotification(prisma, order, excludedUserId = null) {
  if (!order.workspaceId) return;
  const managers = await prisma.user.findMany({
    where: { memberships: { some: { workspaceId: order.workspaceId, status: "active", role: { in: ["admin", "director", "order_manager"] } } } },
    select: { id: true }
  });
  await Promise.all(managers.filter(({ id }) => id !== excludedUserId).map(({ id }) => sendOrderNotification(prisma, order, id, {
    title: "Nouvelle commande",
    body: `${order.number} vient d’être créée.`,
    type: "order_created"
  })));
}

module.exports = { sendOrderAssignmentNotification, sendOrderResumeNotification, sendOrderStatusNotification, sendOrderManagerStatusNotification, sendNewOrderNotification, sendTestPushNotification };
