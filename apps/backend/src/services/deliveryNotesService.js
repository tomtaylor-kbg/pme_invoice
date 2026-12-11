const { Prisma } = require("@prisma/client");
const { paginateResult } = require("../utils/pagination");
const { toNumber } = require("../utils/number");
const { createInvoice } = require("./invoicesService");

const DELIVERY_CURRENCIES = new Set(["USD", "CDF"]);

function buildDeliveryNoteNumber(issueDate, sequence) {
  return `BL-${issueDate.getUTCFullYear()}-${String(sequence).padStart(4, "0")}`;
}

async function getMaxExistingSequence(prisma, workspaceId, year) {
  const prefix = `BL-${year}-`;
  const notes = await prisma.deliveryNote.findMany({
    where: { workspaceId, number: { startsWith: prefix } },
    select: { number: true }
  });
  return notes.reduce((max, note) => {
    const match = note.number.match(/^BL-(\d{4})-(\d+)$/);
    return match && Number(match[1]) === year ? Math.max(max, Number(match[2])) : max;
  }, 0);
}

async function previewNextDeliveryNoteNumber(prisma, workspaceId, data = {}) {
  const issueDate = data.issueDate ? new Date(data.issueDate) : new Date();
  const year = issueDate.getUTCFullYear();
  const [counter, maxExistingSequence] = await Promise.all([
    prisma.deliveryNoteCounter.findUnique({ where: { workspaceId_year: { workspaceId, year } } }),
    getMaxExistingSequence(prisma, workspaceId, year)
  ]);
  return buildDeliveryNoteNumber(issueDate, Math.max(counter?.currentSequence || 0, maxExistingSequence) + 1);
}

async function nextDeliveryNoteNumber(tx, workspaceId, issueDate) {
  const year = issueDate.getUTCFullYear();
  const where = { workspaceId_year: { workspaceId, year } };
  const maxExistingSequence = await getMaxExistingSequence(tx, workspaceId, year);
  const currentCounter = await tx.deliveryNoteCounter.findUnique({ where });
  let counter;
  if (currentCounter) {
    counter = await tx.deliveryNoteCounter.update({
      where,
      data: { currentSequence: { increment: Math.max(1, maxExistingSequence - currentCounter.currentSequence + 1) } }
    });
  } else {
    counter = await tx.deliveryNoteCounter.upsert({
      where,
      create: { workspaceId, year, currentSequence: maxExistingSequence + 1 },
      update: { currentSequence: { increment: 1 } }
    });
  }
  return buildDeliveryNoteNumber(issueDate, counter.currentSequence);
}

function serializeDeliveryNote(note) {
  const customer = note.client || (note.customerName || note.customerCompany || note.customerEmail || note.customerPhone || note.customerAddress
    ? { id: null, firstName: note.customerName || "", lastName: null, displayName: note.customerName || note.customerCompany || "", company: note.customerCompany || null, email: note.customerEmail || "", phone: note.customerPhone || null, address: note.customerAddress || null, isPunctual: true }
    : null);
  return {
    ...note,
    client: customer,
    customer,
    invoice: note.invoice || note.invoiceLinks?.[0]?.invoice || null,
    issueDate: note.issueDate.toISOString(),
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
    totalItems: Number(note.totalItems || 0),
    lines: (note.lines || []).map((line) => ({ ...line, orderedQuantity: Number(line.orderedQuantity || line.quantity), quantity: Number(line.quantity), unit: line.unit || "unité", unitPrice: Number(line.unitPrice || 0) }))
  };
}

function noteInclude() {
  return { client: true, creator: true, lines: true, invoice: { select: { id: true, number: true, status: true } }, invoiceLinks: { include: { invoice: { select: { id: true, number: true, status: true } } } } };
}

async function listDeliveryNotes(prisma, workspaceId, pagination = null) {
  const notes = await prisma.deliveryNote.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}), include: noteInclude() });
  const items = notes.map(serializeDeliveryNote);
  return pagination ? paginateResult(items, await prisma.deliveryNote.count({ where: { workspaceId } }), pagination) : items;
}

async function createDeliveryNote(prisma, data, userId, workspaceId) {
  const lines = (Array.isArray(data.lines) ? data.lines : []).map((line) => ({
    description: String(line.description || "").trim(), orderedQuantity: Math.max(0, Math.floor(toNumber(line.orderedQuantity ?? line.quantity, 0))), quantity: Math.max(1, Math.floor(toNumber(line.quantity, 1))), unit: String(line.unit || "unité").trim() || "unité", unitPrice: new Prisma.Decimal(Math.max(0, toNumber(line.unitPrice, 0)))
  }));
  const issueDate = data.issueDate ? new Date(data.issueDate) : new Date();
  if (data.clientId) {
    const client = await prisma.client.findFirst({ where: { id: data.clientId, workspaceId } });
    if (!client) throw new Error("Le client sélectionné n’appartient pas à ce Bureau.");
  }
  if (data.orderId) {
    const order = await prisma.order.findFirst({ where: { id: data.orderId, workspaceId }, select: { id: true } });
    if (!order) throw new Error("La commande sélectionnée n’appartient pas à ce Bureau.");
  }
  const customer = data.clientId ? {} : {
    customerName: String(data.manualClientName || data.customerName || "").trim() || null,
    customerCompany: String(data.manualClientCompany || data.customerCompany || "").trim() || null,
    customerEmail: String(data.manualClientEmail || data.customerEmail || "").trim() || null,
    customerPhone: String(data.manualClientPhone || data.customerPhone || "").trim() || null,
    customerAddress: String(data.manualClientAddress || data.customerAddress || "").trim() || null
  };
  if (!data.clientId && !customer.customerName && !customer.customerCompany && !customer.customerEmail && !customer.customerPhone && !customer.customerAddress) throw new Error("Un client ou des informations de client ponctuel sont obligatoires.");
  const note = await prisma.$transaction(async (tx) => {
    const number = await nextDeliveryNoteNumber(tx, workspaceId, issueDate);
    return tx.deliveryNote.create({
      data: {
        workspaceId,
        number,
        clientId: data.clientId,
        ...customer,
        userId: userId || null,
        orderId: data.orderId || null,
        issueDate,
        currency: DELIVERY_CURRENCIES.has(String(data.currency || "").toUpperCase()) ? String(data.currency).toUpperCase() : "USD",
        deliveryAddress: String(data.deliveryAddress || "").trim() || null,
        orderReference: String(data.orderReference || "").trim() || null,
        deliveredBy: String(data.deliveredBy || "").trim() || null,
        receivedBy: String(data.receivedBy || "").trim() || null,
        signatureDataUrl: String(data.signatureDataUrl || "").trim() || null,
        notes: String(data.notes || "").trim() || null,
        totalItems: lines.reduce((sum, line) => sum + line.quantity, 0),
        lines: { create: lines }
      }
    });
  }, { maxWait: 10000, timeout: 15000 });
  const completeNote = await prisma.deliveryNote.findUnique({ where: { id: note.id }, include: noteInclude() });
  return serializeDeliveryNote(completeNote);
}

async function updateDeliveryNote(prisma, id, data, workspaceId) {
  const current = await prisma.deliveryNote.findFirst({ where: { id, workspaceId }, include: { lines: true, invoice: true } });
  if (!current) return null;
  if (current.invoice) throw new Error("Un bon de livraison facturé ne peut plus être modifié.");
  if (data.clientId) {
    const client = await prisma.client.findFirst({ where: { id: data.clientId, workspaceId }, select: { id: true } });
    if (!client) throw new Error("Le client sélectionné n’appartient pas à ce Bureau.");
  }
  if (data.orderId) {
    const order = await prisma.order.findFirst({ where: { id: data.orderId, workspaceId }, select: { id: true } });
    if (!order) throw new Error("La commande sélectionnée n’appartient pas à ce Bureau.");
  }
  const lines = Array.isArray(data.lines) ? data.lines.map((line) => ({ description: String(line.description || "").trim(), orderedQuantity: Math.max(0, Math.floor(toNumber(line.orderedQuantity ?? line.quantity, 0))), quantity: Math.max(1, Math.floor(toNumber(line.quantity, 1))), unit: String(line.unit || "unité").trim() || "unité", unitPrice: new Prisma.Decimal(Math.max(0, toNumber(line.unitPrice, 0))) })) : current.lines;
  await prisma.$transaction(async (tx) => {
    await tx.deliveryNote.update({ where: { id }, data: { ...(data.number !== undefined ? { number: String(data.number || "").trim() } : {}), ...(data.clientId !== undefined ? { clientId: data.clientId || null, customerName: null, customerCompany: null, customerEmail: null, customerPhone: null, customerAddress: null } : {}), ...(data.manualClientName !== undefined || data.customerName !== undefined ? { clientId: null, customerName: String(data.manualClientName || data.customerName || "").trim() || null, customerCompany: String(data.manualClientCompany || data.customerCompany || "").trim() || null, customerEmail: String(data.manualClientEmail || data.customerEmail || "").trim() || null, customerPhone: String(data.manualClientPhone || data.customerPhone || "").trim() || null, customerAddress: String(data.manualClientAddress || data.customerAddress || "").trim() || null } : {}), ...(data.orderId !== undefined ? { orderId: data.orderId || null } : {}), ...(data.issueDate ? { issueDate: new Date(data.issueDate) } : {}), ...(data.currency !== undefined ? { currency: DELIVERY_CURRENCIES.has(String(data.currency || "").toUpperCase()) ? String(data.currency).toUpperCase() : "USD" } : {}), ...(data.status ? { status: data.status } : {}), ...(data.deliveryAddress !== undefined ? { deliveryAddress: String(data.deliveryAddress || "").trim() || null } : {}), ...(data.orderReference !== undefined ? { orderReference: String(data.orderReference || "").trim() || null } : {}), ...(data.deliveredBy !== undefined ? { deliveredBy: String(data.deliveredBy || "").trim() || null } : {}), ...(data.receivedBy !== undefined ? { receivedBy: String(data.receivedBy || "").trim() || null } : {}), ...(data.notes !== undefined ? { notes: String(data.notes || "").trim() || null } : {}), totalItems: lines.reduce((sum, line) => sum + line.quantity, 0) } });
    if (Array.isArray(data.lines)) { await tx.deliveryNoteLine.deleteMany({ where: { deliveryNoteId: id } }); await tx.deliveryNoteLine.createMany({ data: lines.map((line) => ({ ...line, deliveryNoteId: id })) }); }
  }, { maxWait: 10000, timeout: 15000 });
  return serializeDeliveryNote(await prisma.deliveryNote.findUnique({ where: { id }, include: noteInclude() }));
}

async function deleteDeliveryNote(prisma, id, workspaceId) { return prisma.deliveryNote.deleteMany({ where: { id, workspaceId } }); }

async function convertDeliveryNote(prisma, id, userId, workspaceId) {
  const note = await prisma.deliveryNote.findFirst({ where: { id, workspaceId }, include: { lines: true, invoice: true } });
  if (!note) return null;
  if (note.invoice) return note.invoice;
  if (note.invoiceLinks?.length) return note.invoiceLinks[0].invoice;
  const settings = await prisma.workspaceSetting.findFirst({ where: { workspaceId } });
  const invoice = await createInvoice(prisma, {
    clientId: note.clientId, customerName: note.customerName, customerCompany: note.customerCompany, customerEmail: note.customerEmail, customerPhone: note.customerPhone, customerAddress: note.customerAddress, userId: userId || note.userId, status: "draft", currency: note.currency || settings?.defaultCurrency || "USD",
    issueDate: new Date().toISOString().slice(0, 10), dueDate: new Date(Date.now() + Number(settings?.paymentTermsDays || 30) * 86400000).toISOString().slice(0, 10),
    taxRate: Number(settings?.vatRate || 20), prefix: settings?.invoicePrefix || "FAC",
    notes: note.orderReference ? `Bon de livraison ${note.number} · Commande ${note.orderReference}` : `Bon de livraison ${note.number}`,
    lines: note.lines.map((line) => ({ description: line.description, quantity: line.quantity, unitPrice: Number(line.unitPrice || 0) }))
  }, workspaceId);
  await prisma.deliveryInvoiceLink.create({ data: { deliveryNoteId: note.id, invoiceId: invoice.id } });
  await prisma.deliveryNote.update({ where: { id }, data: { status: "invoiced" } });
  return invoice;
}

module.exports = { listDeliveryNotes, previewNextDeliveryNoteNumber, createDeliveryNote, updateDeliveryNote, deleteDeliveryNote, convertDeliveryNote };
