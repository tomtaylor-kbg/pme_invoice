const { Prisma } = require("@prisma/client");
const { toNumber } = require("../utils/number");
const { serializeInvoice, serializeInvoiceList, serializePayment, serializeReceipt } = require("../utils/serializers");
const { paginateResult } = require("../utils/pagination");
const { buildInvoiceNumber, parseInvoiceSequence } = require("../utils/invoiceNumber");

function getUtcDayStart(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function normalizeInvoicePrefix(value, fallback = "FAC") {
  const normalized = String(value || fallback || "FAC")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

  return normalized || fallback;
}

function hasPaymentModel(prisma) {
  return Boolean(prisma?.payment?.findMany);
}

function isMissingPaymentTableError(error) {
  return error?.code === "P2021" || String(error?.message || "").includes("public.Payment");
}

function normalizeInvoiceLine(line = {}) {
  return {
    description: String(line.description || "").trim(),
    quantity: Math.max(0, toNumber(line.quantity, 0)),
    unitPrice: new Prisma.Decimal(line.unitPrice || 0)
  };
}

function calculateInvoiceTotal(lines = [], taxRate = 20) {
  const subtotal = lines.reduce((sum, line) => {
    const quantity = Math.max(0, toNumber(line.quantity, 0));
    const unitPrice = Number(line.unitPrice || 0);
    return sum + quantity * unitPrice;
  }, 0);
  return subtotal * (1 + Number(taxRate) / 100);
}

function normalizePaymentAmount(value) {
  return new Prisma.Decimal(Math.max(0, toNumber(value, 0)));
}

function normalizePaymentMethod(value) {
  const method = String(value || "cash").trim().toLowerCase();
  return ["cash", "card", "bank_transfer", "mobile_money", "check", "other"].includes(method) ? method : "cash";
}

function normalizeCustomerSnapshot(data = {}) {
  return {
    customerName: String(data.manualClientName || data.customerName || "").trim() || null,
    customerCompany: String(data.manualClientCompany || data.customerCompany || "").trim() || null,
    customerEmail: String(data.manualClientEmail || data.customerEmail || "").trim() || null,
    customerPhone: String(data.manualClientPhone || data.customerPhone || "").trim() || null,
    customerAddress: String(data.manualClientAddress || data.customerAddress || "").trim() || null
  };
}

function paymentInclude() {
  return {
    recorder: true,
    receipt: true
  };
}

function invoiceInclude(prisma) {
  return {
    client: true,
    creator: true,
    lines: true,
      ...(hasPaymentModel(prisma)
      ? {
          payments: {
            include: paymentInclude(),
            orderBy: { paidAt: "desc" }
          }
          }
        : {}),
    deliveryNote: { select: { id: true, number: true, status: true } },
    deliveryLinks: { include: { deliveryNote: { select: { id: true, number: true, status: true } } } }
  };
}

function invoiceListSelect(prisma, includePayments = true) {
  return {
    id: true,
    number: true,
    clientId: true,
    userId: true,
    status: true,
    currency: true,
    issueDate: true,
    dueDate: true,
    total: true,
    taxRate: true,
    notes: true,
    customerName: true,
    customerCompany: true,
    customerEmail: true,
    customerPhone: true,
    customerAddress: true,
    createdAt: true,
    updatedAt: true,
    client: { select: { id: true, firstName: true, lastName: true, company: true, clientType: true } },
    creator: { select: { id: true, name: true, email: true, role: true } },
    ...(includePayments && hasPaymentModel(prisma) ? { payments: { select: { id: true, amount: true, method: true, paidAt: true, createdAt: true } } } : {}),
    deliveryNote: { select: { id: true, number: true, status: true } },
    deliveryLinks: { select: { deliveryNote: { select: { id: true, number: true, status: true } } } }
  };
}

function shouldMarkInvoicePaid(invoice, totalPaid) {
  return Number(invoice.total || 0) > 0 && totalPaid >= Number(invoice.total || 0);
}

function inferUnpaidStatus(invoice) {
  const cutoff = getUtcDayStart();
  return invoice.dueDate < cutoff ? "overdue" : "sent";
}

function invoiceDateWhere(filters = {}) {
  const dateFilter = {};
  if (filters.issueFrom && !Number.isNaN(new Date(`${filters.issueFrom}T00:00:00.000Z`).getTime())) {
    dateFilter.gte = new Date(`${filters.issueFrom}T00:00:00.000Z`);
  }
  if (filters.issueTo && !Number.isNaN(new Date(`${filters.issueTo}T00:00:00.000Z`).getTime())) {
    const exclusiveTo = new Date(`${filters.issueTo}T00:00:00.000Z`);
    exclusiveTo.setUTCDate(exclusiveTo.getUTCDate() + 1);
    dateFilter.lt = exclusiveTo;
  }
  return Object.keys(dateFilter).length ? { issueDate: dateFilter } : {};
}

function invoicePaymentStatus(invoice = {}) {
  if (invoice.status === "cancelled") return "cancelled";
  const total = Number(invoice.total || 0);
  const amountPaid = Number(invoice.amountPaid || 0);
  const balanceDue = Math.max(0, total - amountPaid);
  if (balanceDue <= 0 || invoice.status === "paid") return "paid";
  if (amountPaid > 0) return "partial";
  return "unpaid";
}

async function syncInvoicePaymentStatus(prisma, invoiceId, workspaceId) {
  let invoice;
  try {
    invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, ...(workspaceId ? { workspaceId } : {}) },
      include: {
        payments: true
      }
    });
  } catch (error) {
    if (!isMissingPaymentTableError(error)) {
      throw error;
    }
    invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, ...(workspaceId ? { workspaceId } : {}) }
    });
  }

  if (!invoice) {
    return null;
  }

  const totalPaid = Array.isArray(invoice.payments) ? invoice.payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0) : 0;
  const nextStatus = shouldMarkInvoicePaid(invoice, totalPaid)
    ? "paid"
    : invoice.status === "paid"
      ? inferUnpaidStatus(invoice)
      : invoice.status;

  if (nextStatus !== invoice.status) {
    await prisma.invoice.update({
      where: { id: invoiceId },
      data: { status: nextStatus }
    });
  }

  return nextStatus;
}

async function syncOverdueInvoices(prisma, workspaceId) {
  const cutoff = getUtcDayStart();
  const result = await prisma.invoice.updateMany({
    where: {
      ...(workspaceId ? { workspaceId } : {}),
      status: "sent",
      dueDate: { lt: cutoff }
    },
    data: {
      status: "overdue"
    }
  });

  return result.count;
}

async function listInvoices(prisma, workspaceId, pagination = null, filters = {}) {
  await syncOverdueInvoices(prisma, workspaceId);
  const where = { ...(workspaceId ? { workspaceId } : {}) };
  if (["USD", "CDF"].includes(String(filters.currency || "").toUpperCase())) where.currency = String(filters.currency).toUpperCase();
  Object.assign(where, invoiceDateWhere(filters));
  if (filters.status && ["draft", "sent", "overdue", "paid", "cancelled"].includes(filters.status)) where.status = filters.status;
  if (filters.clientId) where.clientId = filters.clientId;
  const search = String(filters.search || "").trim();
  if (search) where.OR = [
    { number: { contains: search, mode: "insensitive" } },
    { notes: { contains: search, mode: "insensitive" } },
    { customerName: { contains: search, mode: "insensitive" } },
    { customerCompany: { contains: search, mode: "insensitive" } },
    { client: { is: { firstName: { contains: search, mode: "insensitive" } } } },
    { client: { is: { lastName: { contains: search, mode: "insensitive" } } } },
    { client: { is: { company: { contains: search, mode: "insensitive" } } } }
  ];

  const paymentStatus = ["unpaid", "partial", "paid"].includes(filters.paymentStatus)
    ? filters.paymentStatus
    : null;

  if (paymentStatus) {
    let filteredInvoices;
    try {
      filteredInvoices = await prisma.invoice.findMany({
        where,
        orderBy: { createdAt: "desc" },
        select: invoiceListSelect(prisma)
      });
    } catch (error) {
      if (!isMissingPaymentTableError(error)) {
        throw error;
      }
      filteredInvoices = await prisma.invoice.findMany({
        where,
        orderBy: { createdAt: "desc" },
        select: invoiceListSelect(prisma, false)
      });
    }

    const filteredItems = filteredInvoices
      .map(serializeInvoiceList)
      .filter((invoice) => invoicePaymentStatus(invoice) === paymentStatus);
    if (!pagination) return filteredItems;
    const pageItems = filteredItems.slice(pagination.skip, pagination.skip + pagination.take);
    return paginateResult(pageItems, filteredItems.length, pagination);
  }

  let invoices;
  const countPromise = pagination ? prisma.invoice.count({ where }) : null;
  try {
    const invoicesQuery = prisma.invoice.findMany({ where, orderBy: { createdAt: "desc" }, ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}), select: invoiceListSelect(prisma) });
    invoices = await invoicesQuery;
  } catch (error) {
    if (!isMissingPaymentTableError(error)) {
      throw error;
    }
      invoices = await prisma.invoice.findMany({
      where,
      orderBy: { createdAt: "desc" },
      ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}), select: invoiceListSelect(prisma, false)
    });
  }

  const items = invoices.map(serializeInvoiceList);
  return pagination ? paginateResult(items, await countPromise, pagination) : items;
}

async function getInvoiceSummary(prisma, workspaceId, filters = {}) {
  await syncOverdueInvoices(prisma, workspaceId);
  const where = { ...(workspaceId ? { workspaceId } : {}) };
  if (["USD", "CDF"].includes(String(filters.currency || "").toUpperCase())) where.currency = String(filters.currency).toUpperCase();
  Object.assign(where, invoiceDateWhere(filters));
  const groups = await prisma.invoice.groupBy({
    by: ["status", "currency"],
    where,
    _count: { _all: true },
    _sum: { total: true }
  });
  const summary = { total: 0, amounts: {}, collectedAmounts: {}, statuses: {} };
  for (const group of groups) {
    const status = group.status || "unknown";
    const currency = group.currency || "USD";
    const count = Number(group._count?._all || 0);
    const amount = Number(group._sum?.total || 0);
    summary.total += count;
    summary.amounts[currency] = Number(summary.amounts[currency] || 0) + amount;
    summary.statuses[status] ||= { count: 0, amounts: {} };
    summary.statuses[status].count += count;
    summary.statuses[status].amounts[currency] = Number(summary.statuses[status].amounts[currency] || 0) + amount;
  }

  // Le montant encaissé doit provenir des paiements, et non du total des factures.
  // On ne retient que les factures payées ou ayant reçu un acompte, hors annulées.
  if (prisma.invoice.findMany) {
    try {
      const invoices = await prisma.invoice.findMany({
        where,
        select: {
          status: true,
          currency: true,
          payments: { select: { amount: true } }
        }
      });
      for (const invoice of invoices) {
        if (!["paid", "sent", "overdue"].includes(invoice.status)) continue;
        const paid = (invoice.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
        if (paid <= 0) continue;
        const currency = invoice.currency || "USD";
        summary.collectedAmounts[currency] = Number(summary.collectedAmounts[currency] || 0) + paid;
      }
    } catch (error) {
      if (!isMissingPaymentTableError(error)) throw error;
    }
  }
  return summary;
}

async function getInvoice(prisma, id, workspaceId) {
  const invoice = await prisma.invoice.findFirst({ where: { id, ...(workspaceId ? { workspaceId } : {}) }, include: invoiceInclude(prisma) });
  return invoice ? serializeInvoice(invoice) : null;
}

async function getMaxExistingSequence(prisma, workspaceId) {
  const invoices = await prisma.invoice.findMany({
    where: workspaceId ? { workspaceId } : {},
    select: {
      number: true
    }
  });

  return invoices.reduce((max, invoice) => Math.max(max, parseInvoiceSequence(invoice.number)), 0);
}

async function previewNextInvoiceNumber(prisma, workspaceId, data = {}) {
  const issueDate = data.issueDate ? new Date(data.issueDate) : new Date();
  const counter = await prisma.invoiceCounter.findUnique({
    where: { workspaceId }
  });

  const nextSequence = counter ? counter.currentSequence + 1 : (await getMaxExistingSequence(prisma, workspaceId)) + 1;
  return buildInvoiceNumber(issueDate, nextSequence);
}

async function recordInvoicePayment(tx, invoice, data = {}, workspaceId) {
  const requestedAmount = normalizePaymentAmount(data.amount);
  if (Number(requestedAmount) <= 0) return null;
  if (Number(requestedAmount) > Number(invoice.total || 0) + 0.005) {
    const error = new Error("Le montant du paiement dépasse le total de la facture.");
    error.code = "PAYMENT_EXCEEDS_BALANCE";
    throw error;
  }

  const method = normalizePaymentMethod(data.method);
  let cashSessionId = data.cashSessionId || null;
  if (method === "cash") {
    const activeSession = await tx.cashRegisterSession.findFirst({ where: { workspaceId, status: "open" }, orderBy: { openedAt: "desc" } });
    if (!activeSession) {
      const today = new Date();
      const businessDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
      const closedToday = await tx.cashRegisterSession.findFirst({ where: { workspaceId, status: "closed", businessDate }, select: { id: true } });
      const error = new Error(closedToday ? "La caisse du jour est déjà clôturée. Le paiement ne peut pas être enregistré." : "Ouvrez une session de caisse avant d'enregistrer un paiement.");
      error.code = closedToday ? "CASH_SESSION_CLOSED" : "CASH_SESSION_REQUIRED";
      throw error;
    }
    cashSessionId = activeSession.id;
  }

  const created = await tx.payment.create({
    data: {
      workspaceId,
      invoiceId: invoice.id,
      userId: data.userId || null,
      amount: requestedAmount,
      method,
      cashSessionId,
      paidAt: data.paidAt ? new Date(data.paidAt) : new Date(),
      reference: data.reference || null,
      notes: data.notes || null
    },
    include: paymentInclude()
  });

  await syncInvoicePaymentStatus(tx, invoice.id, workspaceId);
  const invoiceAfterPayment = await tx.invoice.findFirst({
    where: { id: invoice.id, ...(workspaceId ? { workspaceId } : {}) },
    select: { clientId: true, customerName: true, customerCompany: true, customerEmail: true, customerPhone: true, customerAddress: true, total: true, payments: { select: { amount: true } } }
  });
  const totalPaid = (invoiceAfterPayment?.payments || []).reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const paidAt = created.paidAt;
  const year = paidAt.getUTCFullYear();
  const receiptCounter = await tx.receiptCounter.upsert({ where: { workspaceId_year: { workspaceId, year } }, update: { currentSequence: { increment: 1 } }, create: { workspaceId, year, currentSequence: 1 } });
  await tx.receipt.create({ data: { workspaceId, number: `REC-${year}-${String(receiptCounter.currentSequence).padStart(4, "0")}`, paymentId: created.id, invoiceId: invoice.id, clientId: invoiceAfterPayment.clientId, customerName: invoiceAfterPayment.customerName, customerCompany: invoiceAfterPayment.customerCompany, customerEmail: invoiceAfterPayment.customerEmail, customerPhone: invoiceAfterPayment.customerPhone, customerAddress: invoiceAfterPayment.customerAddress, amount: created.amount, method: created.method, receivedAt: created.paidAt, balanceDue: Math.max(0, Number(invoiceAfterPayment.total || 0) - totalPaid) } });

  if (cashSessionId) {
    await tx.cashRegisterMovement.create({ data: { workspaceId, sessionId: cashSessionId, userId: data.userId || null, type: "in", amount: created.amount, currency: invoice.currency, invoiceId: invoice.id, paymentId: created.id, description: `Paiement ${created.method} · facture ${invoice.number}` } });
  }

  return created;
}

async function createInvoice(prisma, data, workspaceId) {
  const lines = Array.isArray(data.lines) ? data.lines.map(normalizeInvoiceLine) : [];
  const taxRate = data.taxRate !== undefined ? toNumber(data.taxRate, 20) : 20;
  const issueDate = data.issueDate ? new Date(data.issueDate) : new Date();
  const dueDate = data.dueDate ? new Date(data.dueDate) : new Date();
  if (workspaceId && data.clientId) {
    const client = await prisma.client.findFirst({ where: { id: data.clientId, workspaceId }, select: { id: true } });
    if (!client) throw new Error("Le client sélectionné n’appartient pas à ce Bureau.");
  }
  if (workspaceId && data.deliveryNoteId) {
    const deliveryNote = await prisma.deliveryNote.findFirst({ where: { id: data.deliveryNoteId, workspaceId }, select: { id: true } });
    if (!deliveryNote) throw new Error("Le bon de livraison sélectionné n’appartient pas à ce Bureau.");
  }

  const created = await prisma.$transaction(async (tx) => {
    const counterWhere = { workspaceId };
    const existingCounter = await tx.invoiceCounter.findUnique({
      where: counterWhere
    });

    let nextSequence;
    if (existingCounter) {
      const counter = await tx.invoiceCounter.update({
        where: counterWhere,
        data: {
          currentSequence: {
            increment: 1
          }
        }
      });
      nextSequence = counter.currentSequence;
    } else {
      nextSequence = (await getMaxExistingSequence(tx, workspaceId)) + 1;
      try {
        await tx.invoiceCounter.create({ data: { workspaceId, currentSequence: nextSequence } });
      } catch (error) {
        if (error?.code === "P2002") {
          const counter = await tx.invoiceCounter.update({
            where: counterWhere,
            data: {
              currentSequence: {
                increment: 1
              }
            }
          });
          nextSequence = counter.currentSequence;
        } else {
          throw error;
        }
      }
    }

    const clientId = data.clientId || null;
    const customer = clientId ? {} : normalizeCustomerSnapshot(data);

    const createdInvoice = await tx.invoice.create({
      data: {
        number: buildInvoiceNumber(issueDate, nextSequence),
        ...(workspaceId ? { workspaceId } : {}),
        clientId,
        ...customer,
        userId: data.userId || null,
        status: data.status || "draft",
        currency: ["CDF", "USD"].includes(String(data.currency || "").toUpperCase()) ? String(data.currency).toUpperCase() : "USD",
        issueDate,
        dueDate,
        total: new Prisma.Decimal(calculateInvoiceTotal(lines, taxRate)),
        taxRate: new Prisma.Decimal(taxRate),
        notes: data.notes || null,
        ...(data.deliveryNoteId ? { deliveryNote: { connect: { id: data.deliveryNoteId } } } : {}),
        lines: lines.length
          ? {
              create: lines
            }
          : undefined
      }
    });

    await recordInvoicePayment(tx, createdInvoice, {
      amount: data.paymentAmount,
      method: data.paymentMethod,
      paidAt: data.paymentDate,
      reference: data.paymentReference,
      notes: data.paymentNotes,
      userId: data.userId
    }, workspaceId);

    return createdInvoice;
  }, { maxWait: 10000, timeout: 15000 });

  await syncOverdueInvoices(prisma, workspaceId);

  const invoice = await prisma.invoice.findUnique({
    where: { id: created.id },
    include: invoiceInclude(prisma)
  });

  return serializeInvoice(invoice);
}

async function updateInvoice(prisma, id, data, workspaceId) {
  const existingInvoice = await prisma.invoice.findFirst({
    where: { id, ...(workspaceId ? { workspaceId } : {}) },
    include: hasPaymentModel(prisma) ? { lines: true, payments: true } : { lines: true }
  });

  const totalPaid = Array.isArray(existingInvoice?.payments)
    ? existingInvoice.payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
    : 0;
  const isSettled = existingInvoice?.status === "paid"
    || (Number(existingInvoice?.total || 0) > 0 && totalPaid >= Number(existingInvoice.total));
  if (isSettled) {
    const error = new Error("Une facture déjà réglée ne peut pas être modifiée.");
    error.code = "INVOICE_SETTLED";
    throw error;
  }
  if (workspaceId && data.clientId) {
    const client = await prisma.client.findFirst({ where: { id: data.clientId, workspaceId }, select: { id: true } });
    if (!client) throw new Error("Le client sélectionné n’appartient pas à ce Bureau.");
  }

  const taxRate = data.taxRate !== undefined ? toNumber(data.taxRate, 20) : (existingInvoice ? Number(existingInvoice.taxRate) : 20);

  const invoiceData = {
    ...(data.number !== undefined ? { number: data.number } : {}),
    ...(data.clientId !== undefined ? {
      clientId: data.clientId || null,
      ...(data.clientId ? {
        customerName: null,
        customerCompany: null,
        customerEmail: null,
        customerPhone: null,
        customerAddress: null
      } : {})
    } : {}),
    ...(data.userId !== undefined ? { userId: data.userId || null } : {}),
    ...(data.status !== undefined ? { status: data.status } : {}),
    ...(data.currency !== undefined ? { currency: data.currency } : {}),
    ...(data.issueDate !== undefined ? { issueDate: new Date(data.issueDate) } : {}),
    ...(data.dueDate !== undefined ? { dueDate: new Date(data.dueDate) } : {}),
    ...(data.taxRate !== undefined ? { taxRate: new Prisma.Decimal(taxRate) } : {}),
    ...(data.notes !== undefined ? { notes: data.notes || null } : {})
  };

  if (data.manualClientName !== undefined || data.customerName !== undefined) {
    Object.assign(invoiceData, normalizeCustomerSnapshot(data), { clientId: null });
  }

  const lines = Array.isArray(data.lines) ? data.lines.map(normalizeInvoiceLine) : null;
  if (lines || data.taxRate !== undefined) {
    const linesToCalculate = lines || (existingInvoice ? existingInvoice.lines : []);
    invoiceData.total = new Prisma.Decimal(calculateInvoiceTotal(linesToCalculate, taxRate));
  }

  const invoice = await prisma.$transaction(async (tx) => {
    await tx.invoice.update({
      where: { id },
      data: invoiceData,
      include: invoiceInclude(tx)
    });

    if (lines) {
      await tx.invoiceLine.deleteMany({
        where: { invoiceId: id }
      });

      if (lines.length > 0) {
        await tx.invoiceLine.createMany({
          data: lines.map((line) => ({
            invoiceId: id,
            description: line.description,
            quantity: line.quantity,
            unitPrice: line.unitPrice
          }))
        });
      }
    }

    return tx.invoice.findUnique({
      where: { id },
      include: invoiceInclude(tx)
    });
  });

  await syncOverdueInvoices(prisma, workspaceId);

  const refreshedInvoice = await prisma.invoice.findUnique({
    where: { id },
    include: invoiceInclude(prisma)
  });

  return serializeInvoice(refreshedInvoice || invoice);
}

async function deleteInvoice(prisma, id, workspaceId) {
  const invoice = await prisma.invoice.findFirst({ where: { id, ...(workspaceId ? { workspaceId } : {}) }, include: hasPaymentModel(prisma) ? { payments: true } : undefined });
  const totalPaid = Array.isArray(invoice?.payments) ? invoice.payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0) : 0;
  if (invoice?.status === "paid" || (Number(invoice?.total || 0) > 0 && totalPaid >= Number(invoice.total))) {
    const error = new Error("Une facture payée ne peut pas être supprimée. Annulez-la pour conserver sa trace.");
    error.code = "INVOICE_SETTLED";
    throw error;
  }
  await prisma.invoice.delete({ where: { id } });
}

async function cancelInvoice(prisma, id, workspaceId) {
  const invoice = await prisma.invoice.findFirst({ where: { id, ...(workspaceId ? { workspaceId } : {}) }, include: hasPaymentModel(prisma) ? { payments: true } : undefined });
  if (!invoice) {
    const error = new Error("Facture introuvable.");
    error.code = "P2025";
    throw error;
  }
  const totalPaid = Array.isArray(invoice.payments) ? invoice.payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0) : 0;
  if (!["paid", "sent", "overdue"].includes(invoice.status) && !(Number(invoice.total || 0) > 0 && totalPaid >= Number(invoice.total))) {
    const error = new Error("Seule une facture envoyée ou payée peut être annulée.");
    error.code = "INVOICE_NOT_SETTLED";
    throw error;
  }
  if (invoice.status === "cancelled") return getInvoice(prisma, id, workspaceId);
  return getInvoice(prisma, (await prisma.invoice.update({ where: { id }, data: { status: "cancelled" } })).id, workspaceId);
}

async function listInvoicePayments(prisma, invoiceId, workspaceId) {
  let invoice;
  try {
    invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId, ...(workspaceId ? { workspaceId } : {}) },
      include: {
        payments: {
          include: paymentInclude(),
          orderBy: { paidAt: "desc" }
        }
      }
    });
  } catch (error) {
    if (!isMissingPaymentTableError(error)) {
      throw error;
    }
    invoice = await prisma.invoice.findUnique({
      where: { id: invoiceId }
    });
  }

  if (!invoice) {
    return null;
  }

  return Array.isArray(invoice.payments) ? invoice.payments.map((payment) => serializePayment(payment)) : [];
}

async function createInvoicePayment(prisma, invoiceId, data = {}, workspaceId) {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, ...(workspaceId ? { workspaceId } : {}) },
    select: { id: true, number: true, currency: true, total: true, payments: { select: { amount: true } } }
  });

  if (!invoice) {
    return null;
  }

  const requestedAmount = normalizePaymentAmount(data.amount);
  const alreadyPaid = (invoice.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  if (alreadyPaid + Number(requestedAmount) > Number(invoice.total || 0) + 0.005) {
    const error = new Error("Le montant du paiement dépasse le solde restant dû de la facture.");
    error.code = "PAYMENT_EXCEEDS_BALANCE";
    throw error;
  }

  const payment = await prisma.$transaction(async (tx) => {
    const method = normalizePaymentMethod(data.method);
    let cashSessionId = data.cashSessionId || null;
    if (method === "cash") {
      const activeSession = await tx.cashRegisterSession.findFirst({ where: { workspaceId, status: "open" }, orderBy: { openedAt: "desc" } });
      if (!activeSession) {
        const today = new Date();
        const businessDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
        const closedToday = await tx.cashRegisterSession.findFirst({ where: { workspaceId, status: "closed", businessDate }, select: { id: true } });
        const error = new Error(closedToday ? "La caisse du jour est déjà clôturée. Le paiement en espèces ne peut pas être enregistré." : "Ouvrez une session de caisse avant d'enregistrer un paiement en espèces.");
        error.code = closedToday ? "CASH_SESSION_CLOSED" : "CASH_SESSION_REQUIRED";
        throw error;
      }
      cashSessionId = activeSession.id;
    }
    const created = await tx.payment.create({
      data: {
        workspaceId,
        invoiceId,
        userId: data.userId || null,
        amount: requestedAmount,
        method,
        cashSessionId,
        paidAt: data.paidAt ? new Date(data.paidAt) : new Date(),
        reference: data.reference || null,
        notes: data.notes || null
      },
      include: paymentInclude()
    });

    await syncInvoicePaymentStatus(tx, invoiceId, workspaceId);
    const invoiceAfterPayment = await tx.invoice.findFirst({ where: { id: invoiceId, ...(workspaceId ? { workspaceId } : {}) }, select: { clientId: true, customerName: true, customerCompany: true, customerEmail: true, customerPhone: true, customerAddress: true, total: true, payments: { select: { amount: true } } } });
    const totalPaid = (invoiceAfterPayment?.payments || []).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const paidAt = data.paidAt ? new Date(data.paidAt) : new Date();
    const year = paidAt.getUTCFullYear();
    const receiptCounter = await tx.receiptCounter.upsert({ where: { workspaceId_year: { workspaceId, year } }, update: { currentSequence: { increment: 1 } }, create: { workspaceId, year, currentSequence: 1 } });
    await tx.receipt.create({ data: { workspaceId, number: `REC-${year}-${String(receiptCounter.currentSequence).padStart(4, "0")}`, paymentId: created.id, invoiceId, clientId: invoiceAfterPayment.clientId, customerName: invoiceAfterPayment.customerName, customerCompany: invoiceAfterPayment.customerCompany, customerEmail: invoiceAfterPayment.customerEmail, customerPhone: invoiceAfterPayment.customerPhone, customerAddress: invoiceAfterPayment.customerAddress, amount: created.amount, method: created.method, receivedAt: created.paidAt, balanceDue: Math.max(0, Number(invoiceAfterPayment.total || 0) - totalPaid) } });

    if (cashSessionId) {
      await tx.cashRegisterMovement.create({ data: { workspaceId, sessionId: cashSessionId, userId: data.userId, type: "in", amount: created.amount, currency: invoice.currency, invoiceId, paymentId: created.id, description: `Paiement ${created.method} · facture ${invoice.number}` } });
    }

    return tx.payment.findUnique({ where: { id: created.id }, include: paymentInclude() });
  });

  return serializePayment(payment);
}

async function updateInvoicePayment(prisma, id, data = {}, workspaceId) {
  const existing = await prisma.payment.findFirst({
    where: { id, ...(workspaceId ? { workspaceId } : {}) },
    select: { invoiceId: true, amount: true, method: true, cashSessionId: true, userId: true, invoice: { select: { number: true, currency: true, total: true, payments: { select: { amount: true } } } } }
  });

  if (!existing) {
    return null;
  }

  if (data.amount !== undefined) {
    const requestedAmount = normalizePaymentAmount(data.amount);
    const alreadyPaidWithoutCurrent = (existing.invoice.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0) - Number(existing.amount || 0);
    if (alreadyPaidWithoutCurrent + Number(requestedAmount) > Number(existing.invoice.total || 0) + 0.005) {
      const error = new Error("Le montant du paiement dépasse le solde restant dû de la facture.");
      error.code = "PAYMENT_EXCEEDS_BALANCE";
      throw error;
    }
  }

  const payment = await prisma.$transaction(async (tx) => {
    let cashSessionId = existing.cashSessionId;
    const nextMethod = data.method !== undefined ? normalizePaymentMethod(data.method) : existing.method;
    if (nextMethod === "cash") {
      if (!cashSessionId) {
        const activeSession = await tx.cashRegisterSession.findFirst({ where: { workspaceId, status: "open" }, orderBy: { openedAt: "desc" } });
        if (!activeSession) {
          const today = new Date();
          const businessDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
          const closedToday = await tx.cashRegisterSession.findFirst({ where: { workspaceId, status: "closed", businessDate }, select: { id: true } });
          const error = new Error(closedToday ? "La caisse du jour est déjà clôturée. Le paiement ne peut pas être rattaché à cette session." : "Ouvrez une session de caisse avant de rattacher ce paiement.");
          error.code = closedToday ? "CASH_SESSION_CLOSED" : "CASH_SESSION_REQUIRED";
          throw error;
        }
        cashSessionId = activeSession.id;
      }
    } else {
      cashSessionId = null;
    }
    const updated = await tx.payment.update({
      where: { id },
      data: {
        ...(data.amount !== undefined ? { amount: normalizePaymentAmount(data.amount) } : {}),
        ...(data.method !== undefined ? { method: nextMethod } : {}),
        cashSessionId,
        ...(data.paidAt !== undefined ? { paidAt: new Date(data.paidAt) } : {}),
        ...(data.reference !== undefined ? { reference: data.reference || null } : {}),
        ...(data.notes !== undefined ? { notes: data.notes || null } : {})
      },
      include: paymentInclude()
    });

    await syncInvoicePaymentStatus(tx, existing.invoiceId, workspaceId);
    await tx.receipt.updateMany({ where: { paymentId: id }, data: { amount: updated.amount, method: updated.method, receivedAt: updated.paidAt } });

    const movement = await tx.cashRegisterMovement.findUnique({ where: { paymentId: id } });
    if (nextMethod === "cash") {
      const movementData = { workspaceId, sessionId: cashSessionId, userId: data.userId || existing.userId, type: "in", amount: updated.amount, currency: existing.invoice.currency, invoiceId: existing.invoiceId, paymentId: id, description: `Paiement ${updated.method} · facture ${existing.invoice.number}` };
      if (movement) await tx.cashRegisterMovement.update({ where: { paymentId: id }, data: movementData });
      else await tx.cashRegisterMovement.create({ data: movementData });
    } else if (movement) {
      await tx.cashRegisterMovement.delete({ where: { paymentId: id } });
    }

    return updated;
  });

  return serializePayment(payment);
}

async function deleteInvoicePayment(prisma, id, workspaceId) {
  const existing = await prisma.payment.findFirst({
    where: { id, ...(workspaceId ? { workspaceId } : {}) },
    select: { invoiceId: true }
  });

  if (!existing) {
    return null;
  }

  await prisma.$transaction(async (tx) => {
    await tx.cashRegisterMovement.deleteMany({ where: { paymentId: id } });
    await tx.payment.delete({ where: { id } });
    await syncInvoicePaymentStatus(tx, existing.invoiceId, workspaceId);
  });

  return true;
}

async function getPaymentReceipt(prisma, paymentId, workspaceId) {
  const receipt = await prisma.receipt.findFirst({ where: { paymentId, ...(workspaceId ? { workspaceId } : {}) } });
  return receipt ? serializeReceipt(receipt) : null;
}

module.exports = {
  syncOverdueInvoices,
  listInvoices,
  getInvoiceSummary,
  getInvoice,
  previewNextInvoiceNumber,
  createInvoice,
  updateInvoice,
  deleteInvoice,
  cancelInvoice,
  listInvoicePayments,
  createInvoicePayment,
  updateInvoicePayment,
  deleteInvoicePayment,
  getPaymentReceipt
};
