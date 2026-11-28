const { test } = require("node:test");
const assert = require("node:assert/strict");
const { payOrder } = require("./orderPaymentService");

const date = new Date("2026-11-28T10:00:00.000Z");

function orderFixture(overrides = {}) {
  return {
    id: "order-1",
    number: "CMD-2026-0001",
    workspaceId: "bureau-a",
    status: "pending",
    paymentStatus: "unpaid",
    userId: "reception-1",
    clientId: null,
    customerName: "Client comptoir",
    customerCompany: null,
    customerEmail: null,
    customerPhone: null,
    customerAddress: null,
    total: 100,
    currency: "USD",
    notes: null,
    issueDate: date,
    dueDate: null,
    createdAt: date,
    updatedAt: date,
    blockedReason: null,
    priority: "normal",
    lines: [{ id: "line-1", description: "Affiche", quantity: 1, unit: "unité", unitPrice: 100, createdAt: date, updatedAt: date }],
    events: [],
    client: null,
    operator: null,
    manager: null,
    creator: null,
    proforma: null,
    convertedInvoice: null,
    ...overrides
  };
}

test("un encaissement en espèces exige une session de caisse", async () => {
  let invoiceCreated = false;
  const tx = {
    order: { findFirst: async () => orderFixture() },
    cashRegisterSession: { findFirst: async () => null },
    invoice: { create: async () => { invoiceCreated = true; } }
  };
  const prisma = { $transaction: async (callback) => callback(tx) };

  await assert.rejects(
    payOrder(prisma, "order-1", { amount: 100, method: "cash" }, { id: "cashier-1" }, "bureau-a"),
    (error) => error.code === "CASH_SESSION_REQUIRED"
  );
  assert.equal(invoiceCreated, false);
});

test("l'encaissement crée facture, paiement, reçu, mouvement et libère la commande", async () => {
  const calls = [];
  const invoice = {
    id: "invoice-1", number: "FAC-2026-0001", status: "paid", currency: "USD", total: 100,
    issueDate: date, dueDate: date, clientId: null, customerName: "Client comptoir", customerCompany: null,
    customerEmail: null, customerPhone: null, customerAddress: null, notes: "Commande CMD-2026-0001",
    lines: [{ id: "invoice-line-1", description: "Affiche", quantity: 1, unitPrice: 100 }]
  };
  const payment = { id: "payment-1", amount: 100, method: "cash", paidAt: date, reference: null, notes: null };
  const receipt = { id: "receipt-1", number: "REC-2026-0001", amount: 100, method: "cash", receivedAt: date, balanceDue: 0 };
  const updatedOrder = orderFixture({ status: "ready", paymentStatus: "paid", paidAt: date, paidById: "cashier-1" });
  const tx = {
    order: {
      findFirst: async () => orderFixture(),
      update: async ({ data }) => { calls.push(["order.update", data]); return updatedOrder; }
    },
    cashRegisterSession: { findFirst: async () => ({ id: "session-1" }) },
    workspaceSetting: { findFirst: async () => ({ invoicePrefix: "FAC", vatRate: "20", paymentTermsDays: "30" }) },
    invoiceCounter: { upsert: async ({ create }) => { calls.push(["invoiceCounter", create]); return { currentSequence: 1 }; } },
    invoice: { create: async ({ data }) => { calls.push(["invoice.create", data]); return invoice; } },
    payment: { create: async ({ data }) => { calls.push(["payment.create", data]); return payment; } },
    receiptCounter: { upsert: async ({ create }) => { calls.push(["receiptCounter", create]); return { currentSequence: 1 }; } },
    receipt: { create: async ({ data }) => { calls.push(["receipt.create", data]); return receipt; } },
    cashRegisterMovement: { create: async ({ data }) => { calls.push(["movement.create", data]); return {}; } },
    orderEvent: { create: async ({ data }) => { calls.push(["event.create", data]); return {}; } }
  };
  const prisma = { $transaction: async (callback) => callback(tx) };

  const result = await payOrder(prisma, "order-1", { amount: 100, method: "cash" }, { id: "cashier-1" }, "bureau-a");

  assert.equal(result.order.status, "ready");
  assert.equal(result.order.paymentStatus, "paid");
  assert.equal(result.invoice.number, "FAC-2026-0001");
  assert.equal(result.receipt.number, "REC-2026-0001");
  assert.deepEqual(calls.map(([name]) => name), [
    "invoiceCounter", "invoice.create", "payment.create", "receiptCounter", "receipt.create", "movement.create", "event.create", "order.update"
  ]);
  assert.equal(calls[1][1].orderId, "order-1");
  assert.equal(calls[2][1].cashSessionId, "session-1");
  assert.equal(calls[5][1].invoiceId, "invoice-1");
});

test("une commande d'un autre Bureau est introuvable pour l'encaissement", async () => {
  let requestedWhere;
  const prisma = {
    $transaction: async (callback) => callback({ order: { findFirst: async ({ where }) => { requestedWhere = where; return null; } } })
  };

  assert.equal(await payOrder(prisma, "order-from-b", { amount: 100 }, { id: "cashier-1" }, "bureau-a"), null);
  assert.deepEqual(requestedWhere, { id: "order-from-b", workspaceId: "bureau-a" });
});
