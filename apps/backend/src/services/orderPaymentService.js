const { Prisma } = require("@prisma/client");
const { serializeOrder } = require("./ordersService");

const PAYMENT_METHODS = new Set(["cash", "card", "bank_transfer", "mobile_money", "check", "other"]);

function normalizePaymentMethod(value) {
  const method = String(value || "cash").trim().toLowerCase();
  return PAYMENT_METHODS.has(method) ? method : "cash";
}

function normalizeAmount(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Le montant encaissé est invalide.");
  return amount;
}

function serializeInvoiceForPayment(invoice, payment, receipt) {
  const client = invoice.client || (invoice.customerName || invoice.customerCompany || invoice.customerEmail || invoice.customerPhone || invoice.customerAddress
    ? {
        id: null,
        firstName: invoice.customerName || "",
        lastName: null,
        displayName: invoice.customerName || invoice.customerCompany || "",
        company: invoice.customerCompany || null,
        email: invoice.customerEmail || "",
        phone: invoice.customerPhone || null,
        address: invoice.customerAddress || null,
        isPunctual: true
      }
    : null);
  return {
    id: invoice.id, number: invoice.number, status: invoice.status, currency: invoice.currency,
    total: Number(invoice.total), issueDate: invoice.issueDate.toISOString(), dueDate: invoice.dueDate.toISOString(),
    clientId: invoice.clientId, client, customerName: invoice.customerName, customerCompany: invoice.customerCompany,
    customerEmail: invoice.customerEmail, customerPhone: invoice.customerPhone, customerAddress: invoice.customerAddress,
    notes: invoice.notes,
    lines: (invoice.lines || []).map((line) => ({ id: line.id, description: line.description, quantity: line.quantity, unitPrice: Number(line.unitPrice), lineTotal: Number(line.unitPrice) * Number(line.quantity || 0) })),
    payments: [{ id: payment.id, amount: Number(payment.amount), method: payment.method, paidAt: payment.paidAt.toISOString(), reference: payment.reference, notes: payment.notes }],
    receipt: { id: receipt.id, number: receipt.number, amount: Number(receipt.amount), method: receipt.method, receivedAt: receipt.receivedAt.toISOString(), balanceDue: Number(receipt.balanceDue) }
  };
}

async function payOrder(prisma, orderId, data = {}, user, workspaceId) {
  const amount = normalizeAmount(data.amount);
  const method = normalizePaymentMethod(data.method);
  const paidAt = data.paidAt ? new Date(data.paidAt) : new Date();
  if (Number.isNaN(paidAt.getTime())) throw new Error("La date du paiement est invalide.");

  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, workspaceId }, include: { lines: true, client: true } });
    if (!order) return null;
    if (order.paymentStatus === "paid" || order.convertedInvoice) {
      const error = new Error("Cette commande a déjà été encaissée."); error.code = "ORDER_ALREADY_PAID"; throw error;
    }
    if (order.status !== "pending") {
      const error = new Error("Seule une commande en attente d’encaissement peut être encaissée."); error.code = "ORDER_NOT_PAYABLE"; throw error;
    }
    if (Math.abs(amount - Number(order.total)) > 0.001) {
      const error = new Error("Le montant encaissé doit correspondre au total de la commande."); error.code = "ORDER_AMOUNT_MISMATCH"; throw error;
    }

    let cashSessionId = null;
    if (method === "cash") {
      const session = await tx.cashRegisterSession.findFirst({ where: { workspaceId, status: "open" }, orderBy: { openedAt: "desc" } });
      if (!session) { const error = new Error("Ouvrez une session de caisse avant d’encaisser cette commande en espèces."); error.code = "CASH_SESSION_REQUIRED"; throw error; }
      cashSessionId = session.id;
    }

    const settings = await tx.workspaceSetting.findFirst({ where: { workspaceId } });
    const prefix = String(settings?.invoicePrefix || "FAC").replace(/[^A-Z0-9]/gi, "").toUpperCase() || "FAC";
    const year = paidAt.getUTCFullYear();
    const invoiceCounter = await tx.invoiceCounter.upsert({ where: { workspaceId_prefix_year: { workspaceId, prefix, year } }, update: { currentSequence: { increment: 1 } }, create: { workspaceId, prefix, year, currentSequence: 1 } });
    const invoice = await tx.invoice.create({
      data: {
        workspaceId, number: `${prefix}-${year}-${String(invoiceCounter.currentSequence).padStart(4, "0")}`,
        clientId: order.clientId, customerName: order.customerName, customerCompany: order.customerCompany,
        customerEmail: order.customerEmail, customerPhone: order.customerPhone, customerAddress: order.customerAddress,
        userId: user?.id || order.userId, orderId: order.id, status: "paid", currency: order.currency,
        issueDate: paidAt, dueDate: new Date(paidAt.getTime() + Number(settings?.paymentTermsDays || 30) * 86400000),
        total: order.total, taxRate: new Prisma.Decimal(settings?.vatRate || 20),
        notes: order.notes ? `Commande ${order.number}\n${order.notes}` : `Commande ${order.number}`,
        lines: { create: order.lines.map((line) => ({ description: line.description, quantity: line.quantity, unitPrice: line.unitPrice })) }
      }, include: { lines: true, client: true }
    });
    const payment = await tx.payment.create({ data: { workspaceId, invoiceId: invoice.id, userId: user?.id || null, amount: new Prisma.Decimal(amount), method, cashSessionId, paidAt, reference: String(data.reference || "").trim() || null, notes: String(data.notes || "").trim() || null } });
    const receiptCounter = await tx.receiptCounter.upsert({ where: { workspaceId_year: { workspaceId, year } }, update: { currentSequence: { increment: 1 } }, create: { workspaceId, year, currentSequence: 1 } });
    const receipt = await tx.receipt.create({ data: { workspaceId, number: `REC-${year}-${String(receiptCounter.currentSequence).padStart(4, "0")}`, paymentId: payment.id, invoiceId: invoice.id, clientId: order.clientId, customerName: order.customerName, customerCompany: order.customerCompany, customerEmail: order.customerEmail, customerPhone: order.customerPhone, customerAddress: order.customerAddress, amount: payment.amount, method, receivedAt: paidAt, balanceDue: 0 } });
    if (cashSessionId) await tx.cashRegisterMovement.create({ data: { workspaceId, sessionId: cashSessionId, userId: user?.id, type: "in", amount: payment.amount, currency: order.currency, invoiceId: invoice.id, paymentId: payment.id, description: `Commande ${order.number} · facture ${invoice.number} · ${method}` } });
    await tx.orderEvent.create({ data: { orderId: order.id, userId: user?.id || null, action: "paid", fromStatus: order.status, toStatus: "ready", note: `Commande encaissée · facture ${invoice.number}` } });
    const updatedOrder = await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "paid", paidAt, paidById: user?.id || null, status: "ready" }, include: { lines: true, client: true, events: { include: { user: true }, orderBy: { createdAt: "desc" } }, operator: true, manager: true, creator: true, proforma: true, convertedInvoice: true } });
    return { order: updatedOrder, invoice, payment, receipt };
  }, { maxWait: 10000, timeout: 30000 });

  if (!result) return null;
  return { order: serializeOrder(result.order), invoice: serializeInvoiceForPayment(result.invoice, result.payment, result.receipt), payment: { id: result.payment.id, amount: Number(result.payment.amount), method: result.payment.method, paidAt: result.payment.paidAt.toISOString() }, receipt: { id: result.receipt.id, number: result.receipt.number, amount: Number(result.receipt.amount), method: result.receipt.method, receivedAt: result.receipt.receivedAt.toISOString(), balanceDue: Number(result.receipt.balanceDue) } };
}

module.exports = { payOrder };
