const { test } = require("node:test");
const assert = require("node:assert/strict");
const { transitionOrder } = require("./ordersService");

const date = new Date("2026-11-28T10:00:00.000Z");

function orderFixture(overrides = {}) {
  return {
    id: "order-1", workspaceId: "bureau-a", status: "processing", paymentStatus: "paid", operatorId: "operator-1",
    number: "CMD-2026-0001", clientId: null, customerName: "Client", customerCompany: null, customerEmail: null, customerPhone: null, customerAddress: null,
    total: 100, currency: "USD", notes: null, blockedReason: null, issueDate: date, dueDate: null, createdAt: date, updatedAt: date,
    lines: [{ id: "line-1", description: "Affiche", quantity: 1, unit: "unité", unitPrice: 100, createdAt: date, updatedAt: date }],
    events: [], client: null, operator: { id: "operator-1", name: "Opérateur", email: "operator@example.test" }, manager: null, creator: null, proforma: null, convertedInvoice: null,
    ...overrides
  };
}

test("un opérateur ne peut pas agir sur la commande d'un autre opérateur", async () => {
  const prisma = { order: { findFirst: async () => orderFixture({ operatorId: "other-operator" }) } };
  await assert.rejects(
    transitionOrder(prisma, "order-1", "complete", {}, { id: "operator-1", role: "order_operator", workspaceId: "bureau-a" }),
    (error) => error.code === "ORDER_ACTION_FORBIDDEN"
  );
});

test("la remise à la production peut précéder l'affectation de l'opérateur", async () => {
  const updated = orderFixture({ status: "assigned", operatorId: null });
  const tx = {
    orderEvent: { create: async () => ({}) },
    order: { update: async () => updated }
  };
  const prisma = {
    order: { findFirst: async () => orderFixture({ status: "ready", operatorId: null }) },
    $transaction: async (callback) => callback(tx)
  };
  const result = await transitionOrder(prisma, "order-1", "release", {}, { id: "cashier-1", role: "cashier", workspaceId: "bureau-a" });
  assert.equal(result.status, "assigned");
});

test("un caissier peut finaliser une commande en production", async () => {
  const updated = orderFixture({ status: "completed", completedAt: date, completedById: "cashier-1" });
  const tx = {
    orderEvent: { create: async () => ({}) },
    order: { update: async () => updated }
  };
  const prisma = {
    order: { findFirst: async () => orderFixture() },
    $transaction: async (callback) => callback(tx)
  };

  const result = await transitionOrder(prisma, "order-1", "complete", {}, { id: "cashier-1", role: "cashier", workspaceId: "bureau-a" });

  assert.equal(result.status, "completed");
});

test("le blocage exige un motif", async () => {
  const prisma = { order: { findFirst: async () => orderFixture() } };
  await assert.rejects(
    transitionOrder(prisma, "order-1", "block", {}, { id: "operator-1", role: "order_operator", workspaceId: "bureau-a" }),
    (error) => error.code === "ORDER_BLOCK_REASON_REQUIRED"
  );
});

test("une action dédiée journalise et applique la transition", async () => {
  let eventData;
  let updateData;
  const updated = orderFixture({ status: "completed", completedAt: date, completedById: "operator-1" });
  const tx = {
    orderEvent: { create: async ({ data }) => { eventData = data; return {}; } },
    order: { update: async ({ data }) => { updateData = data; return updated; } }
  };
  const prisma = {
    order: { findFirst: async () => orderFixture() },
    user: { findMany: async () => [] },
    $transaction: async (callback) => callback(tx)
  };

  const result = await transitionOrder(prisma, "order-1", "complete", {}, { id: "operator-1", role: "order_operator", workspaceId: "bureau-a" });

  assert.equal(result.status, "completed");
  assert.equal(updateData.status, "completed");
  assert.equal(updateData.completedById, "operator-1");
  assert.equal(eventData.action, "completed");
  assert.equal(eventData.fromStatus, "processing");
  assert.equal(eventData.toStatus, "completed");
});
