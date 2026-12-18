const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createInvoice, getInvoiceSummary } = require("./invoicesService");

test("getInvoiceSummary agrège les montants par statut et devise", async () => {
  const prisma = {
    invoice: {
      updateMany: async () => ({ count: 0 }),
      groupBy: async () => [
        { status: "paid", currency: "USD", _count: { _all: 2 }, _sum: { total: 150 } },
        { status: "overdue", currency: "USD", _count: { _all: 1 }, _sum: { total: 40 }
        }
      ]
    }
  };

  assert.deepEqual(await getInvoiceSummary(prisma), {
    total: 3,
    amounts: { USD: 190 },
    collectedAmounts: {},
    statuses: {
      paid: { count: 2, amounts: { USD: 150 } },
      overdue: { count: 1, amounts: { USD: 40 } }
    }
  });
});

test("createInvoice gives Prisma enough time for its transaction", async () => {
  const now = new Date("2026-09-26T12:00:00.000Z");
  let transactionOptions;
  let createdInvoiceData;
  const invoiceRecord = {
    id: "invoice-1",
    number: "2026-09-0001",
    total: 120,
    taxRate: 20,
    issueDate: now,
    dueDate: now,
    createdAt: now,
    updatedAt: now,
    lines: [],
    payments: []
  };
  const tx = {
    invoiceCounter: {
      findUnique: async () => ({ currentSequence: 0 }),
      update: async () => ({ currentSequence: 1 })
    },
    invoice: {
      create: async ({ data }) => {
        createdInvoiceData = data;
        return invoiceRecord;
      }
    }
  };
  const prisma = {
    $transaction: async (callback, options) => {
      transactionOptions = options;
      return callback(tx);
    },
    invoice: {
      updateMany: async () => ({ count: 0 }),
      findUnique: async () => invoiceRecord
    }
  };

  const invoice = await createInvoice(prisma, {
    issueDate: now.toISOString(),
    dueDate: now.toISOString(),
    clientId: "client-1"
  });

  assert.deepEqual(transactionOptions, { maxWait: 10000, timeout: 15000 });
  assert.equal(createdInvoiceData.number, "2026-09-0001");
  assert.equal(invoice.number, "2026-09-0001");
});

test("createInvoice conserve le client ponctuel sans créer de fiche CRM", async () => {
  const now = new Date("2026-09-26T12:00:00.000Z");
  let createdInvoiceData;
  const invoiceRecord = {
    id: "invoice-2",
    number: "2026-09-0002",
    total: 0,
    taxRate: 20,
    issueDate: now,
    dueDate: now,
    createdAt: now,
    updatedAt: now,
    lines: [],
    payments: []
  };
  const tx = {
    invoiceCounter: {
      findUnique: async () => ({ currentSequence: 1 }),
      update: async () => ({ currentSequence: 2 })
    },
    invoice: {
      create: async ({ data }) => {
        createdInvoiceData = data;
        return invoiceRecord;
      }
    }
  };
  const prisma = {
    $transaction: async (callback) => callback(tx),
    invoice: {
      updateMany: async () => ({ count: 0 }),
      findUnique: async () => invoiceRecord
    }
  };

  await createInvoice(prisma, {
    manualClientName: "Client comptoir",
    issueDate: now.toISOString(),
    dueDate: now.toISOString()
  });

  assert.equal(createdInvoiceData.clientId, null);
  assert.equal(createdInvoiceData.customerName, "Client comptoir");
  assert.equal(createdInvoiceData.customerEmail, null);
});
