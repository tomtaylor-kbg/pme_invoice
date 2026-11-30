const { Prisma } = require("@prisma/client");
const { serializeCashDisbursement } = require("../utils/serializers");
const { toNumber } = require("../utils/number");
const { paginateResult } = require("../utils/pagination");

function cashDisbursementNumber(year, sequence) {
  return `BS-${year}-${String(sequence).padStart(5, "0")}`;
}

function normalizeCashDisbursement(data = {}) {
  const kind = data.kind === "external_deposit" ? "external_deposit" : "disbursement";
  const amount = toNumber(data.amount, 0);
  const exchangeRate = kind === "external_deposit" ? toNumber(data.exchangeRate, 0) : null;
  const settlementAmount = kind === "external_deposit" ? toNumber(data.settlementAmount, 0) : null;
  return {
    amount: new Prisma.Decimal(amount.toFixed(2)),
    currency: ["CDF", "USD"].includes(String(data.currency || "").trim().toUpperCase()) ? String(data.currency).trim().toUpperCase() : "USD",
    kind,
    settlementAmount: settlementAmount ? new Prisma.Decimal(settlementAmount.toFixed(2)) : null,
    settlementCurrency: kind === "external_deposit" ? "USD" : null,
    exchangeRate: exchangeRate ? new Prisma.Decimal(exchangeRate.toFixed(6)) : null,
    category: String(data.category || "autre").trim(),
    beneficiary: String(data.beneficiary || "").trim(),
    reason: String(data.reason || "").trim(),
    paidAt: new Date(`${data.paidAt}T00:00:00.000Z`),
    notes: String(data.notes || "").trim() || null
  };
}

async function listCashDisbursements(prisma, workspaceId, pagination = null) {
  const records = await prisma.cashDisbursement.findMany({
    where: { workspaceId },
    include: { recorder: true },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    ...(pagination ? { skip: pagination.skip, take: pagination.take } : {})
  });
  const items = records.map(serializeCashDisbursement);
  return pagination ? paginateResult(items, await prisma.cashDisbursement.count({ where: { workspaceId } }), pagination) : items;
}

async function createCashDisbursement(prisma, data, userId, workspaceId) {
  const normalized = normalizeCashDisbursement(data);
  const year = normalized.paidAt.getUTCFullYear();
  const created = await prisma.$transaction(async (tx) => {
    const session = await tx.cashRegisterSession.findFirst({ where: { workspaceId, status: "open" }, orderBy: { openedAt: "desc" } });
    if (!session) {
      const today = new Date();
      const businessDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
      const closedToday = await tx.cashRegisterSession.findFirst({ where: { workspaceId, status: "closed", businessDate }, select: { businessDate: true } });
      const error = new Error(closedToday ? "La caisse du jour est déjà clôturée. Aucun décaissement ou versement ne peut être ajouté." : "Ouvrez une session de caisse avant d'enregistrer une sortie.");
      error.code = closedToday ? "CASH_SESSION_CLOSED" : "CASH_SESSION_REQUIRED";
      throw error;
    }
    const counter = await tx.cashDisbursementCounter.upsert({
      where: { workspaceId_year: { workspaceId, year } },
      create: { workspaceId, year, currentSequence: 1 },
      update: { currentSequence: { increment: 1 } }
    });
    const created = await tx.cashDisbursement.create({
      data: {
        ...normalized,
        workspaceId,
        number: cashDisbursementNumber(year, counter.currentSequence),
        userId: userId || null,
        cashSessionId: session.id
      },
      include: { recorder: true }
    });
    const movementDescription = normalized.kind === "external_deposit"
      ? `${normalized.reason} · Versement externe ${normalized.settlementAmount.toString()} USD · Taux ${normalized.exchangeRate.toString()}`
      : normalized.reason;
    await tx.cashRegisterMovement.create({ data: { workspaceId, sessionId: session.id, userId, type: "out", amount: normalized.amount, currency: normalized.currency, cashDisbursementId: created.id, description: movementDescription } });
    return created;
  });
  return serializeCashDisbursement(created);
}

async function updateCashDisbursement(prisma, id, data, workspaceId) {
  const normalized = normalizeCashDisbursement(data);
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.cashDisbursement.update({
      where: { id },
      data: normalized,
      include: { recorder: true }
    });
    const movementDescription = normalized.kind === "external_deposit"
      ? `${normalized.reason} · Versement externe ${normalized.settlementAmount.toString()} USD · Taux ${normalized.exchangeRate.toString()}`
      : normalized.reason;
    await tx.cashRegisterMovement.updateMany({ where: { cashDisbursementId: id, workspaceId }, data: { amount: normalized.amount, currency: normalized.currency, description: movementDescription } });
    return result;
  });
  return serializeCashDisbursement(updated);
}

async function deleteCashDisbursement(prisma, id, workspaceId) {
  await prisma.$transaction(async (tx) => {
    await tx.cashRegisterMovement.deleteMany({ where: { cashDisbursementId: id, workspaceId } });
    await tx.cashDisbursement.delete({ where: { id } });
  });
}

module.exports = { listCashDisbursements, createCashDisbursement, updateCashDisbursement, deleteCashDisbursement };
