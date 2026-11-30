const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

async function sendOrderAssignmentNotification(prisma, order, operatorId) {
  if (!operatorId || typeof fetch !== "function") return;
  const tokens = await prisma.pushToken.findMany({ where: { userId: operatorId, enabled: true }, select: { token: true } });
  if (!tokens.length) return;
  const response = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(tokens.map(({ token }) => ({ to: token, sound: "default", title: "Nouvelle commande assignée", body: `${order.number} vous a été assignée.`, data: { type: "order_assigned", orderId: order.id }, channelId: "orders", priority: "high" })))
  });
  if (!response.ok) throw new Error(`Expo Push API a répondu ${response.status}.`);
  const payload = await response.json().catch(() => ({}));
  const invalidTokens = (payload.data || []).map((ticket, index) => ticket?.status === "error" && ["DeviceNotRegistered", "InvalidCredentials"].includes(ticket.details?.error) ? tokens[index]?.token : null).filter(Boolean);
  if (invalidTokens.length) await prisma.pushToken.updateMany({ where: { token: { in: invalidTokens } }, data: { enabled: false } });
}

module.exports = { sendOrderAssignmentNotification };
