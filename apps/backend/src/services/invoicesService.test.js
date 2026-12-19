const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createInvoice, getInvoiceSummary, listInvoices } = require("./invoicesService");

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

function invoiceListFixture(id, paymentStatus) {
  const amount = paymentStatus === "paid" ? 100 : paymentStatus === "partial" ? 25 : 0;
  return {
    id,
    number: id,
    status: paymentStatus === "paid" ? "paid" : "sent",
    total: 100,
    currency: "USD",
    issueDate: new Date("2026-12-01T00:00:00.000Z"),
    dueDate: new Date("2026-12-31T00:00:00.000Z"),
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    payments: amount ? [{ id: `${id}-payment`, amount }] : [],
    client: null,
    creator: null,
    deliveryLinks: []
  };
}

test("listInvoices considère les brouillons sans paiement comme impayés et exclut les annulées", async () => {
  const records = [
    { ...invoiceListFixture("draft-unpaid", "unpaid"), status: "draft" },
    { ...invoiceListFixture("sent-unpaid", "unpaid"), status: "sent" },
    invoiceListFixture("partial", "partial"),
    invoiceListFixture("paid", "paid"),
    { ...invoiceListFixture("cancelled", "unpaid"), status: "cancelled" }
  ];
  const prisma = {
    invoice: {
      updateMany: async () => ({ count: 0 }),
      findMany: async () => records
    },
    payment: { findMany: async () => [] }
  };

  const unpaid = await listInvoices(
    prisma,
    "workspace-1",
    { page: 1, pageSize: 10, skip: 0, take: 10 },
    { paymentStatus: "unpaid" },
  );

  assert.deepEqual(unpaid.items.map((item) => item.id), ["draft-unpaid", "sent-unpaid"]);
  assert.equal(unpaid.pagination.total, 2);
});

test("listInvoices filtre le paiement avant la pagination", async () => {
  for (const paymentStatus of ["unpaid", "partial", "paid"]) {
    const otherStatuses = ["unpaid", "partial", "paid"].filter((value) => value !== paymentStatus);
    const records = [
      invoiceListFixture(`${paymentStatus}-other-1`, otherStatuses[0]),
      invoiceListFixture(`${paymentStatus}-other-2`, otherStatuses[1]),
      invoiceListFixture(`${paymentStatus}-target`, paymentStatus)
    ];
    let findManyArgs;
    const prisma = {
      invoice: {
        updateMany: async () => ({ count: 0 }),
        findMany: async (args) => {
          findManyArgs = args;
          return records;
        }
      },
      payment: { findMany: async () => [] }
    };

    const result = await listInvoices(
      prisma,
      "workspace-1",
      { page: 1, pageSize: 2, skip: 0, take: 2 },
      { paymentStatus },
    );

    assert.equal(findManyArgs.skip, undefined);
    assert.equal(findManyArgs.take, undefined);
    assert.deepEqual(result.items.map((item) => item.id), [`${paymentStatus}-target`]);
    assert.equal(result.pagination.total, 1);
    assert.equal(result.pagination.pageCount, 1);
  }
});

test("listInvoices conserve le filtre métier status avec paymentStatus", async () => {
  const records = [
    { ...invoiceListFixture("overdue-unpaid", "unpaid"), status: "overdue" },
    { ...invoiceListFixture("sent-unpaid", "unpaid"), status: "sent" }
  ];
  let findManyWhere;
  const prisma = {
    invoice: {
      updateMany: async () => ({ count: 0 }),
      findMany: async ({ where }) => {
        findManyWhere = where;
        return records.filter((record) => !where.status || record.status === where.status);
      }
    },
    payment: { findMany: async () => [] }
  };

  const result = await listInvoices(
    prisma,
    "workspace-1",
    { page: 1, pageSize: 10, skip: 0, take: 10 },
    { status: "overdue", paymentStatus: "unpaid" },
  );

  assert.equal(findManyWhere.status, "overdue");
  assert.equal(result.pagination.total, 1);
  assert.deepEqual(result.items.map((item) => item.id), ["overdue-unpaid"]);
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
