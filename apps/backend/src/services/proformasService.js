const { Prisma } = require("@prisma/client");
const { toNumber } = require("../utils/number");
const { createInvoice } = require("./invoicesService");
const { paginateResult } = require("../utils/pagination");

function serializeProforma(proforma) {
  return {
    ...proforma,
    total: Number(proforma.total),
    taxRate: Number(proforma.taxRate),
    issueDate: proforma.issueDate.toISOString(),
    validUntil: proforma.validUntil.toISOString(),
    createdAt: proforma.createdAt.toISOString(),
    updatedAt: proforma.updatedAt.toISOString(),
    lines: (proforma.lines || []).map((line) => ({
      ...line,
      unitPrice: Number(line.unitPrice),
      lineTotal: Number(line.unitPrice) * Number(line.quantity || 0),
      createdAt: line.createdAt.toISOString(),
      updatedAt: line.updatedAt.toISOString()
    }))
  };
}

function serializeProformaList(proforma) {
  return {
    id: proforma.id,
    number: proforma.number,
    clientId: proforma.clientId,
    userId: proforma.userId,
    status: proforma.status,
    paymentMethod: proforma.paymentMethod,
    currency: proforma.currency,
    issueDate: proforma.issueDate.toISOString(),
    validUntil: proforma.validUntil.toISOString(),
    total: Number(proforma.total),
    taxRate: Number(proforma.taxRate),
    notes: proforma.notes,
    customerName: proforma.customerName,
    customerCompany: proforma.customerCompany,
    customerEmail: proforma.customerEmail,
    customerPhone: proforma.customerPhone,
    customerAddress: proforma.customerAddress,
    createdAt: proforma.createdAt.toISOString(),
    updatedAt: proforma.updatedAt.toISOString(),
    client: proforma.client ? {
      id: proforma.client.id,
      firstName: proforma.client.firstName,
      lastName: proforma.client.lastName,
      company: proforma.client.company,
      email: proforma.client.email,
      clientType: proforma.client.clientType
    } : proforma.customerName || proforma.customerCompany ? { id: null, firstName: proforma.customerName || "", lastName: null, displayName: proforma.customerName || proforma.customerCompany, company: proforma.customerCompany || null, email: proforma.customerEmail || "", isPunctual: true } : null,
    convertedInvoice: proforma.convertedInvoice ? { id: proforma.convertedInvoice.id, number: proforma.convertedInvoice.number } : null
  };
}

function calculateTotal(lines = [], taxRate = 20) {
  const subtotal = lines.reduce((sum, line) => sum + Math.max(0, toNumber(line.quantity)) * Math.max(0, toNumber(line.unitPrice)), 0);
  return subtotal * (1 + Math.max(0, toNumber(taxRate, 20)) / 100);
}

function resolveCustomer(data) {
  if (data.clientMode !== "manual") return { clientId: data.clientId || null };
  return {
    clientId: null,
    customerName: String(data.manualClientName || "").trim() || null,
    customerCompany: String(data.manualClientCompany || "").trim() || null,
    customerEmail: String(data.manualClientEmail || "").trim() || null,
    customerPhone: String(data.manualClientPhone || "").trim() || null,
    customerAddress: String(data.manualClientAddress || "").trim() || null
  };
}

async function listProformas(prisma, workspaceId, pagination = null) {
  const records = await prisma.proforma.findMany({
    where: { workspaceId },
    orderBy: { createdAt: "desc" },
    ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}),
    select: {
      id: true, number: true, clientId: true, customerName: true, customerCompany: true, customerEmail: true, customerPhone: true, customerAddress: true, userId: true, status: true, paymentMethod: true, currency: true,
      issueDate: true, validUntil: true, total: true, taxRate: true, notes: true, createdAt: true, updatedAt: true,
      client: { select: { id: true, firstName: true, lastName: true, company: true, email: true, clientType: true } },
      convertedInvoice: { select: { id: true, number: true } }
    }
  });
  const items = records.map(serializeProformaList);
  return pagination ? paginateResult(items, await prisma.proforma.count({ where: { workspaceId } }), pagination) : items;
}

async function getProforma(prisma, id, workspaceId) {
  const record = await prisma.proforma.findFirst({ where: { id, workspaceId }, include: { client: true, lines: true, convertedInvoice: true } });
  return record ? serializeProforma(record) : null;
}

async function createProforma(prisma, data, userId, workspaceId) {
  const lines = Array.isArray(data.lines) ? data.lines : [];
  const issueDate = data.issueDate ? new Date(data.issueDate) : new Date();
  const validUntil = data.validUntil ? new Date(data.validUntil) : issueDate;
  const year = issueDate.getUTCFullYear();
  if (workspaceId && data.clientMode !== "manual" && data.clientId) {
    const client = await prisma.client.findFirst({ where: { id: data.clientId, workspaceId }, select: { id: true } });
    if (!client) throw new Error("Le client sélectionné n’appartient pas à ce Bureau.");
  }
  const proforma = await prisma.$transaction(async (tx) => {
    const customer = resolveCustomer(data);
    const counter = await tx.proformaCounter.upsert({
      where: { workspaceId_year: { workspaceId, year } },
      update: { currentSequence: { increment: 1 } },
      create: { workspaceId, year, currentSequence: 1 }
    });
    const number = `PRO-${year}-${String(counter.currentSequence).padStart(4, "0")}`;
    return tx.proforma.create({
      data: {
        number,
        workspaceId,
        ...customer,
        userId: userId || null,
        paymentMethod: data.paymentMethod || "cash",
        currency: ["CDF", "USD"].includes(String(data.currency || "").toUpperCase()) ? String(data.currency).toUpperCase() : "USD",
        issueDate,
        validUntil,
        total: new Prisma.Decimal(calculateTotal(lines, data.taxRate)),
        taxRate: new Prisma.Decimal(Math.max(0, toNumber(data.taxRate, 20))),
        notes: String(data.notes || "").trim() || null,
        lines: { create: lines.map((line) => ({
          description: String(line.description || "").trim(),
          quantity: Math.max(0, Math.floor(toNumber(line.quantity))),
          unitPrice: new Prisma.Decimal(Math.max(0, toNumber(line.unitPrice)))
        })) }
      },
    include: { client: true, lines: true }
    });
  });
  return serializeProforma(proforma);
}

async function updateProforma(prisma, id, data, workspaceId) {
  const current = await prisma.proforma.findFirst({ where: { id, workspaceId }, include: { lines: true } });
  if (!current) return null;
  const lines = Array.isArray(data.lines) ? data.lines : current.lines;
  const taxRate = data.taxRate !== undefined ? Math.max(0, toNumber(data.taxRate, 20)) : Number(current.taxRate);
  return prisma.$transaction(async (tx) => {
    const customer = data.clientMode !== undefined ? resolveCustomer(data) : { clientId: data.clientId };
    await tx.proforma.update({
      where: { id },
      data: {
        ...customer,
        ...(data.currency !== undefined ? { currency: data.currency } : {}),
        ...(data.issueDate !== undefined ? { issueDate: new Date(data.issueDate) } : {}),
        ...(data.validUntil !== undefined ? { validUntil: new Date(data.validUntil) } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.paymentMethod !== undefined ? { paymentMethod: data.paymentMethod } : {}),
        ...(data.notes !== undefined ? { notes: String(data.notes || "").trim() || null } : {}),
        ...(data.taxRate !== undefined ? { taxRate: new Prisma.Decimal(taxRate) } : {}),
        total: new Prisma.Decimal(calculateTotal(lines, taxRate))
      }
    });
    if (Array.isArray(data.lines)) {
      await tx.proformaLine.deleteMany({ where: { proformaId: id } });
      if (lines.length) await tx.proformaLine.createMany({ data: lines.map((line) => ({
        proformaId: id,
        description: String(line.description || "").trim(),
        quantity: Math.max(0, Math.floor(toNumber(line.quantity))),
        unitPrice: new Prisma.Decimal(Math.max(0, toNumber(line.unitPrice)))
      })) });
    }
    const result = await tx.proforma.findUnique({ where: { id }, include: { client: true, lines: true } });
    return serializeProforma(result);
  });
}

async function deleteProforma(prisma, id, workspaceId) {
  await prisma.proforma.deleteMany({ where: { id, workspaceId } });
}

async function convertProforma(prisma, id, userId, workspaceId) {
  const proforma = await prisma.proforma.findFirst({ where: { id, workspaceId }, include: { lines: true } });
  if (!proforma) return null;
  if (proforma.convertedInvoiceId) {
    return prisma.invoice.findUnique({ where: { id: proforma.convertedInvoiceId } });
  }
  if (proforma.status !== "accepted") throw new Error("Seules les pro forma acceptées peuvent être converties.");

  const settings = await prisma.workspaceSetting.findFirst({ where: { workspaceId } });
  const invoice = await createInvoice(prisma, {
    clientId: proforma.clientId,
    customerName: proforma.customerName,
    customerCompany: proforma.customerCompany,
    customerEmail: proforma.customerEmail,
    customerPhone: proforma.customerPhone,
    customerAddress: proforma.customerAddress,
    userId: userId || proforma.userId,
    status: "draft",
    currency: proforma.currency,
    issueDate: new Date().toISOString().slice(0, 10),
    dueDate: proforma.validUntil.toISOString().slice(0, 10),
    taxRate: Number(proforma.taxRate),
    notes: proforma.notes,
    prefix: settings?.invoicePrefix || "FAC",
    lines: proforma.lines.map((line) => ({ description: line.description, quantity: line.quantity, unitPrice: Number(line.unitPrice) }))
  }, workspaceId);
  await prisma.proforma.update({ where: { id }, data: { status: "converted", convertedInvoiceId: invoice.id } });
  return invoice;
}

module.exports = { listProformas, getProforma, createProforma, updateProforma, deleteProforma, convertProforma };
