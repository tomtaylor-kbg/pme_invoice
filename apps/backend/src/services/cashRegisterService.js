const { Prisma } = require("@prisma/client");
const { paginateResult } = require("../utils/pagination");
const { sendCashSessionNotification } = require("./pushNotificationsService");

function businessDate(value = new Date()) {
  const source = value instanceof Date ? value : new Date(`${value}T00:00:00.000Z`);
  return new Date(Date.UTC(source.getUTCFullYear(), source.getUTCMonth(), source.getUTCDate()));
}

function businessDateLabel(value) {
  return value.toISOString().slice(0, 10);
}

function serializeSession(session) {
  const movements = (session.movements || []).map((movement) => ({ ...movement, amount: Number(movement.amount), createdAt: movement.createdAt.toISOString(), conversion: movement.conversion ? { ...movement.conversion, sourceAmount: Number(movement.conversion.sourceAmount), targetAmount: Number(movement.conversion.targetAmount), exchangeRate: Number(movement.conversion.exchangeRate) } : null }));
  const openingBalances = session.openingBalances && typeof session.openingBalances === "object"
    ? session.openingBalances
    : { [session.currency || "USD"]: Number(session.openingBalance || 0) };
  const expectedBalances = movements.reduce((balances, movement) => {
    const currency = movement.currency || session.currency || "USD";
    const sign = movement.type === "in" ? 1 : -1;
    balances[currency] = Number(balances[currency] || 0) + sign * Number(movement.amount || 0);
    return balances;
  }, Object.fromEntries(Object.entries(openingBalances).map(([key, value]) => [key, Number(value || 0)])));
  return {
    ...session,
    businessDate: businessDateLabel(session.businessDate || session.openedAt),
    currency: session.currency || "USD",
    openingBalances,
    openingBalance: Number(session.openingBalance),
    expectedBalances,
    closingBalance: session.closingBalance === null ? null : Number(session.closingBalance),
    expectedBalance: Number(expectedBalances[session.currency || "USD"] || 0),
    openedAt: session.openedAt.toISOString(),
    closedAt: session.closedAt?.toISOString() || null,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
    operator: session.operator ? { id: session.operator.id, name: session.operator.name, email: session.operator.email } : null,
    movements
  };
}

const include = { operator: true, movements: { orderBy: { createdAt: "asc" }, include: { payment: { select: { id: true } }, cashDisbursement: { select: { kind: true } }, cashDeposit: { select: { number: true, status: true } }, conversion: { select: { id: true, sourceCurrency: true, sourceAmount: true, targetCurrency: true, targetAmount: true, exchangeRate: true } } } } };

async function getActiveSession(prisma, userId, workspaceId) {
  const session = await prisma.cashRegisterSession.findFirst({ where: { workspaceId, status: "open" }, orderBy: { openedAt: "desc" }, include });
  return session ? serializeSession(session) : null;
}

async function openSession(prisma, userId, data = {}, workspaceId) {
  const current = await prisma.cashRegisterSession.findFirst({ where: { workspaceId, status: "open" } });
  if (current) throw new Error("Une session de caisse est déjà ouverte.");
  const day = businessDate(data.businessDate || new Date());
  const existingDay = await prisma.cashRegisterSession.findFirst({ where: { workspaceId, businessDate: day } });
  if (existingDay) {
    const error = new Error(`La caisse de la journée ${businessDateLabel(day)} est déjà clôturée. Aucun mouvement ne peut être ajouté à cette journée.`);
    error.code = "CASH_SESSION_CLOSED";
    throw error;
  }
  const currency = ["CDF", "USD"].includes(String(data.currency || "").trim().toUpperCase()) ? String(data.currency).trim().toUpperCase() : "USD";
  const openingBalance = Number(data.openingBalance || 0);
  const openingBalances = data.openingBalances && typeof data.openingBalances === "object" ? data.openingBalances : { [currency]: openingBalance };
  const session = await prisma.cashRegisterSession.create({ data: { workspaceId, userId, businessDate: day, currency, openingBalance: new Prisma.Decimal(openingBalance), openingBalances, notes: data.notes || null }, include });
  void sendCashSessionNotification(prisma, session, "opened", userId).catch(() => {});
  return serializeSession(session);
}

async function listSessions(prisma, userId, workspaceId) {
  const sessions = await prisma.cashRegisterSession.findMany({ where: { workspaceId }, orderBy: { openedAt: "desc" }, take: 50, include });
  return sessions.map(serializeSession);
}

async function getCarryForward(prisma, userId, workspaceId) {
  const previous = await prisma.cashRegisterSession.findFirst({ where: { workspaceId, status: "closed" }, orderBy: [{ businessDate: "desc" }, { closedAt: "desc" }], select: { businessDate: true, currency: true, closingBalance: true, closingBalances: true } });
  if (!previous) return { sourceDate: null, balances: {} };
  const balances = previous.closingBalances && typeof previous.closingBalances === "object"
    ? Object.fromEntries(Object.entries(previous.closingBalances).map(([currency, amount]) => [String(currency).toUpperCase(), Number(amount || 0)]))
    : { [previous.currency || "USD"]: Number(previous.closingBalance || 0) };
  return { sourceDate: businessDateLabel(previous.businessDate), balances };
}

async function getDailyReport(prisma, user, value = new Date(), workspaceId) {
  const day = businessDate(value);
  const nextDay = new Date(day);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const previous = await prisma.cashRegisterSession.findFirst({
    where: { workspaceId, status: "closed", businessDate: { lt: day } },
    orderBy: [{ businessDate: "desc" }, { closedAt: "desc" }],
    select: { businessDate: true, currency: true, closingBalance: true, closingBalances: true }
  });
  const sessions = await prisma.cashRegisterSession.findMany({ where: { workspaceId, OR: [{ businessDate: day }, { movements: { some: { createdAt: { gte: day, lt: nextDay } } } }] }, orderBy: { openedAt: "asc" }, include });
  const carryForward = previous ? {
    sourceDate: businessDateLabel(previous.businessDate),
    balances: previous.closingBalances && typeof previous.closingBalances === "object"
      ? Object.fromEntries(Object.entries(previous.closingBalances).map(([currency, amount]) => [String(currency).toUpperCase(), Number(amount || 0)]))
      : { [previous.currency || "USD"]: Number(previous.closingBalance || 0) }
  } : null;
  const report = { date: businessDateLabel(day), carryForward, sessions: sessions.map(serializeSession), totals: {}, inTotals: {}, outTotals: {}, depositTotals: {}, conversionTotals: {}, netTotals: {} };
  for (const session of report.sessions) {
    for (const [currency, amount] of Object.entries(session.expectedBalances || {})) {
      report.totals[currency] = Number(report.totals[currency] || 0) + Number(amount || 0);
    }
    for (const movement of (session.movements || []).filter((item) => item.createdAt >= day.toISOString() && item.createdAt < nextDay.toISOString())) {
      const currency = movement.currency || session.currency || "USD";
      const amount = Number(movement.amount || 0);
      if (movement.conversionId) {
        report.conversionTotals[currency] = report.conversionTotals[currency] || { in: 0, out: 0 };
        report.conversionTotals[currency][movement.type === "in" ? "in" : "out"] += amount;
        continue;
      }
      const target = movement.type === "in" ? report.inTotals : (movement.cashDepositId || movement.cashDisbursement?.kind === "external_deposit") ? report.depositTotals : report.outTotals;
      target[currency] = Number(target[currency] || 0) + amount;
      report.netTotals[currency] = Number(report.netTotals[currency] || 0) + (movement.type === "in" ? amount : -amount);
    }
  }
  return report;
}

async function getMonthlyReport(prisma, user, value = new Date(), workspaceId) {
  const raw = String(value || "").slice(0, 7);
  const match = /^(\d{4})-(\d{2})$/.exec(raw);
  const year = match ? Number(match[1]) : new Date().getUTCFullYear();
  const month = match ? Number(match[2]) - 1 : new Date().getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1));
  const end = new Date(Date.UTC(year, month + 1, 1));
  const sessions = await prisma.cashRegisterSession.findMany({ where: { workspaceId, OR: [{ businessDate: { gte: start, lt: end } }, { movements: { some: { createdAt: { gte: start, lt: end } } } }] }, orderBy: { openedAt: "asc" }, include });
  const report = { period: `${year}-${String(month + 1).padStart(2, "0")}`, sessions: sessions.map(serializeSession), inTotals: {}, outTotals: {}, depositTotals: {}, conversionTotals: {}, netTotals: {} };
  for (const session of report.sessions) {
    for (const movement of (session.movements || []).filter((item) => item.createdAt >= start.toISOString() && item.createdAt < end.toISOString())) {
      const currency = movement.currency || session.currency || "USD";
      const amount = Number(movement.amount || 0);
      if (movement.conversionId) {
        report.conversionTotals[currency] = report.conversionTotals[currency] || { in: 0, out: 0 };
        report.conversionTotals[currency][movement.type === "in" ? "in" : "out"] += amount;
        continue;
      }
      const target = movement.type === "in" ? report.inTotals : (movement.cashDepositId || movement.cashDisbursement?.kind === "external_deposit") ? report.depositTotals : report.outTotals;
      target[currency] = Number(target[currency] || 0) + amount;
      report.netTotals[currency] = Number(report.netTotals[currency] || 0) + (movement.type === "in" ? amount : -amount);
    }
  }
  return report;
}

async function getReportHistory(prisma, user, pagination = null, workspaceId) {
  const sessions = await prisma.cashRegisterSession.findMany({
    where: { workspaceId, status: "closed" },
    orderBy: [{ businessDate: "desc" }, { closedAt: "desc" }],
    ...(pagination ? { skip: pagination.skip, take: pagination.take } : { take: 90 }),
    select: { id: true, businessDate: true, currency: true, closingBalance: true, closingBalances: true, openedAt: true, closedAt: true, operator: { select: { id: true, name: true, email: true } } }
  });
  const items = sessions.map((session) => ({
    id: session.id,
    date: businessDateLabel(session.businessDate),
    currency: session.currency || "USD",
    closingBalances: session.closingBalances && typeof session.closingBalances === "object" ? session.closingBalances : { [session.currency || "USD"]: Number(session.closingBalance || 0) },
    openedAt: session.openedAt.toISOString(),
    closedAt: session.closedAt?.toISOString() || null,
    operator: session.operator
  }));
  return pagination
    ? paginateResult(items, await prisma.cashRegisterSession.count({ where: { workspaceId, status: "closed" } }), pagination)
    : items;
}

async function closeSession(prisma, id, userId, data = {}, workspaceId) {
  const session = await prisma.cashRegisterSession.findFirst({ where: { id, workspaceId, status: "open" }, include });
  if (!session) return null;
  const current = serializeSession(session);
  const primaryClosingValue = data.closingBalance ?? data.closingBalances?.[session.currency] ?? data.closingBalances?.[String(session.currency || "USD").toUpperCase()] ?? session.expectedBalance ?? 0;
  const closingBalance = Number(primaryClosingValue);
  if (!Number.isFinite(closingBalance) || closingBalance < 0) throw new Error("Le fonds de caisse final est invalide.");
  const closingBalances = data.closingBalances && typeof data.closingBalances === "object" ? Object.fromEntries(Object.entries(data.closingBalances).map(([currency, amount]) => {
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount < 0) throw new Error(`Le fonds final ${currency} est invalide.`);
    return [String(currency).toUpperCase(), numericAmount];
  })) : { [session.currency || "USD"]: closingBalance };
  const updated = await prisma.cashRegisterSession.update({ where: { id }, data: { status: "closed", closedAt: new Date(), closingBalance, closingBalances, expectedBalance: current.expectedBalance, expectedBalances: current.expectedBalances, notes: data.notes ?? session.notes }, include });
  void sendCashSessionNotification(prisma, updated, "closed", userId).catch(() => {});
  return serializeSession(updated);
}

async function addMovement(prisma, userId, data = {}, workspaceId) {
  const session = await prisma.cashRegisterSession.findFirst({ where: { id: data.sessionId, workspaceId, status: "open" } });
  if (!session) {
    const closedToday = await prisma.cashRegisterSession.findFirst({ where: { workspaceId, status: "closed", businessDate: businessDate(new Date()) }, select: { businessDate: true } });
    const error = new Error(closedToday ? `La caisse de la journée ${businessDateLabel(closedToday.businessDate)} est déjà clôturée. Ouvrez une nouvelle journée pour enregistrer un mouvement.` : "Aucune session de caisse ouverte.");
    error.code = closedToday ? "CASH_SESSION_CLOSED" : "CASH_SESSION_REQUIRED";
    throw error;
  }
  if (data.type === "out") throw new Error("Les sorties doivent être enregistrées via un bon de décaissement.");
  const type = "in";
  const currency = ["CDF", "USD"].includes(String(data.currency || session.currency || "").trim().toUpperCase()) ? String(data.currency || session.currency).trim().toUpperCase() : "USD";
  const movement = await prisma.cashRegisterMovement.create({ data: { workspaceId, sessionId: session.id, userId, type, amount: new Prisma.Decimal(data.amount || 0), currency, description: String(data.description || "Mouvement de caisse").trim() } });
  return { ...movement, amount: Number(movement.amount), createdAt: movement.createdAt.toISOString() };
}

async function deleteMovement(prisma, id, workspaceId) {
  const movement = await prisma.cashRegisterMovement.findUnique({
    where: { id, workspaceId },
    include: { payment: { select: { id: true } }, cashDisbursement: { select: { number: true } }, cashDeposit: { select: { number: true } } }
  });
  if (!movement) return null;
  if (movement.payment || movement.cashDisbursement || movement.cashDeposit || movement.invoiceId) {
    const error = new Error("Ce mouvement est lié à une autre opération et ne peut pas être supprimé ici.");
    error.code = "CASH_MOVEMENT_LINKED";
    throw error;
  }
  await prisma.cashRegisterMovement.delete({ where: { id } });
  return movement;
}

async function resetCashRegisterData(prisma, workspaceId) {
  return prisma.$transaction(async (transaction) => {
    const movements = await transaction.cashRegisterMovement.deleteMany({ where: { workspaceId } });
    const sessions = await transaction.cashRegisterSession.deleteMany({ where: { workspaceId } });
    const disbursements = await transaction.cashDisbursement.deleteMany({ where: { workspaceId } });
    const deposits = await transaction.cashDeposit.deleteMany({ where: { workspaceId } });
    return {
      movements: movements.count,
      sessions: sessions.count,
      disbursements: disbursements.count,
      deposits: deposits.count
    };
  });
}

module.exports = { getActiveSession, openSession, listSessions, getCarryForward, getDailyReport, getMonthlyReport, getReportHistory, closeSession, addMovement, deleteMovement, resetCashRegisterData };
