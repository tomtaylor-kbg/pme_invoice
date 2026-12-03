const { Prisma } = require("@prisma/client");
const { paginateResult } = require("../utils/pagination");

function depositNumber(year, sequence) { return `VER-${year}-${String(sequence).padStart(5, "0")}`; }
function include() { return { creator: true, cashSession: true, cashMovements: true }; }
function serialize(record) {
  const amountCdf = record.amountCdf === null || record.amountCdf === undefined ? (record.currency === "CDF" ? Number(record.amount) : 0) : Number(record.amountCdf);
  const amountUsd = record.amountUsd === null || record.amountUsd === undefined ? (record.currency === "USD" ? Number(record.amount) : 0) : Number(record.amountUsd);
  return { ...record, amount: Number(record.amount), amountCdf, amountUsd, validatedAt: record.validatedAt?.toISOString() || null, cancelledAt: record.cancelledAt?.toISOString() || null, createdAt: record.createdAt.toISOString(), updatedAt: record.updatedAt.toISOString(), creator: record.creator ? { id: record.creator.id, name: record.creator.name, email: record.creator.email, role: record.creator.role } : null, cashMovements: (record.cashMovements || []).map((movement) => ({ id: movement.id, type: movement.type, amount: Number(movement.amount), currency: movement.currency })) };
}

async function listCashDeposits(prisma, workspaceId, pagination = null) { const records = await prisma.cashDeposit.findMany({ where: { workspaceId }, include: include(), orderBy: [{ createdAt: "desc" }], ...(pagination ? { skip: pagination.skip, take: pagination.take } : {}) }); const items = records.map(serialize); return pagination ? paginateResult(items, await prisma.cashDeposit.count({ where: { workspaceId } }), pagination) : items; }

async function createCashDeposit(prisma, data, userId, workspaceId) {
  const created = await prisma.$transaction(async (tx) => {
    const session = await tx.cashRegisterSession.findFirst({ where: { workspaceId, status: "open" }, orderBy: { openedAt: "desc" } });
    if (!session) { const error = new Error("Ouvrez une session de caisse avant de créer un versement."); error.code = "CASH_SESSION_REQUIRED"; throw error; }
    const year = new Date().getUTCFullYear();
    const counter = await tx.cashDepositCounter.upsert({ where: { workspaceId_year: { workspaceId, year } }, create: { workspaceId, year, currentSequence: 1 }, update: { currentSequence: { increment: 1 } } });
    const amountCdf = Number(data.amountCdf || 0).toFixed(2);
    const amountUsd = Number(data.amountUsd || 0).toFixed(2);
    const legacyCurrency = Number(amountCdf) > 0 ? "CDF" : "USD";
    const legacyAmount = Number(amountCdf) > 0 ? amountCdf : amountUsd;
    return tx.cashDeposit.create({ data: { workspaceId, number: depositNumber(year, counter.currentSequence), userId: userId || null, cashSessionId: session.id, amount: new Prisma.Decimal(legacyAmount), currency: legacyCurrency, amountCdf: new Prisma.Decimal(amountCdf), amountUsd: new Prisma.Decimal(amountUsd), destination: data.destination, reason: String(data.reason).trim(), reference: String(data.reference || "").trim() || null, notes: String(data.notes || "").trim() || null }, include: include() });
  });
  return serialize(created);
}

async function validateCashDeposit(prisma, id, userId, workspaceId) {
  const result = await prisma.$transaction(async (tx) => {
    const deposit = await tx.cashDeposit.findFirst({ where: { id, workspaceId }, include: { cashSession: { include: { movements: true } } } });
    if (!deposit) return null;
    if (deposit.status !== "draft") throw new Error("Seul un versement en brouillon peut être validé.");
    const session = await tx.cashRegisterSession.findFirst({ where: { id: deposit.cashSessionId || "", workspaceId, status: "open" }, include: { movements: true } });
    if (!session) throw new Error("La session de caisse du versement n’est plus ouverte.");
    const balances = session.openingBalances && typeof session.openingBalances === "object" ? Object.fromEntries(Object.entries(session.openingBalances).map(([key, value]) => [key, Number(value || 0)])) : { [session.currency || "USD"]: Number(session.openingBalance || 0) };
    for (const movement of session.movements) { const currency = movement.currency || session.currency || "USD"; balances[currency] = Number(balances[currency] || 0) + (movement.type === "in" ? Number(movement.amount) : -Number(movement.amount)); }
    const amounts = [{ currency: "CDF", amount: deposit.amountCdf ?? (deposit.currency === "CDF" ? deposit.amount : 0) }, { currency: "USD", amount: deposit.amountUsd ?? (deposit.currency === "USD" ? deposit.amount : 0) }].filter(({ amount }) => Number(amount || 0) > 0);
    for (const { currency, amount } of amounts) {
      const available = Number(balances[currency] || 0);
      if (available < Number(amount)) {
        const error = new Error(`Solde insuffisant en ${currency}. Disponible : ${available.toFixed(2)} ${currency}.`);
        error.code = "CASH_INSUFFICIENT_FUNDS";
        throw error;
      }
      if (Math.abs(available - Number(amount)) > 0.005) {
        const error = new Error(`Le versement doit reprendre tout le solde ${currency} de la caisse (${available.toFixed(2)} ${currency}) afin de la remettre à zéro.`);
        error.code = "CASH_DEPOSIT_MUST_CLEAR_BALANCE";
        throw error;
      }
    }
    for (const [currency, availableValue] of Object.entries(balances)) {
      const available = Number(availableValue || 0);
      if (available <= 0.005) continue;
      const requested = Number(amounts.find((item) => item.currency === currency)?.amount || 0);
      if (Math.abs(available - requested) > 0.005) {
        const error = new Error(`Le versement doit reprendre tout le solde ${currency} de la caisse (${available.toFixed(2)} ${currency}) afin de la remettre à zéro.`);
        error.code = "CASH_DEPOSIT_MUST_CLEAR_BALANCE";
        throw error;
      }
    }
    for (const { currency, amount } of amounts) {
      await tx.cashRegisterMovement.create({ data: { workspaceId, sessionId: session.id, userId, type: "out", amount, currency, cashDepositId: deposit.id, description: `Versement ${deposit.number} · ${deposit.destination} · ${deposit.reason}` } });
    }
    return tx.cashDeposit.update({ where: { id }, data: { status: "validated", validatedAt: new Date() }, include: include() });
  });
  return result ? serialize(result) : null;
}

async function cancelCashDeposit(prisma, id, userId, workspaceId) {
  const deposit = await prisma.cashDeposit.findFirst({ where: { id, workspaceId } });
  if (!deposit) return null;
  if (deposit.status === "cancelled") return serialize(deposit);
  return serialize(await prisma.$transaction(async (tx) => {
    if (deposit.status === "validated") {
      const session = await tx.cashRegisterSession.findFirst({ where: { id: deposit.cashSessionId || "", workspaceId, status: "open" } });
      if (!session) throw new Error("Ouvrez la session de caisse du versement pour pouvoir l’annuler.");
      const amounts = [{ currency: "CDF", amount: deposit.amountCdf ?? (deposit.currency === "CDF" ? deposit.amount : 0) }, { currency: "USD", amount: deposit.amountUsd ?? (deposit.currency === "USD" ? deposit.amount : 0) }].filter(({ amount }) => Number(amount || 0) > 0);
      for (const { currency, amount } of amounts) {
        await tx.cashRegisterMovement.create({ data: { workspaceId, sessionId: session.id, userId, type: "in", amount, currency, description: `Annulation du versement ${deposit.number} · ${deposit.destination}` } });
      }
    }
    return tx.cashDeposit.update({ where: { id }, data: { status: "cancelled", cancelledAt: new Date() }, include: include() });
  }));
}

module.exports = { listCashDeposits, createCashDeposit, validateCashDeposit, cancelCashDeposit };
