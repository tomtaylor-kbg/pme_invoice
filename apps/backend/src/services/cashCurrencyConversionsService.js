const { Prisma } = require("@prisma/client");

const CURRENCIES = new Set(["CDF", "USD"]);

async function createCashCurrencyConversion(prisma, data = {}, userId, workspaceId) {
  const sourceCurrency = String(data.sourceCurrency || "").toUpperCase();
  const targetCurrency = String(data.targetCurrency || "").toUpperCase();
  const sourceAmount = Number(data.sourceAmount);
  if (!CURRENCIES.has(sourceCurrency) || !CURRENCIES.has(targetCurrency) || sourceCurrency === targetCurrency) throw new Error("Les devises source et cible doivent être USD et CDF.");
  if (!Number.isFinite(sourceAmount) || sourceAmount <= 0) throw new Error("Le montant à convertir doit être positif.");
  const description = String(data.description || `Conversion interne ${sourceCurrency} vers ${targetCurrency}`).trim();
  return prisma.$transaction(async (tx) => {
    const setting = await tx.workspaceSetting.findFirst({ where: { workspaceId }, select: { exchangeRateCdfPerUsd: true } });
    const rateCdfPerUsd = Number(setting?.exchangeRateCdfPerUsd);
    if (!Number.isFinite(rateCdfPerUsd) || rateCdfPerUsd <= 0) throw new Error("Le taux CDF/USD doit être configuré dans les paramètres.");
    const targetAmount = Number((sourceCurrency === "USD" ? sourceAmount * rateCdfPerUsd : sourceAmount / rateCdfPerUsd).toFixed(2));
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) throw new Error("Le montant converti est invalide.");
    const exchangeRate = targetAmount / sourceAmount;
    const session = await tx.cashRegisterSession.findFirst({ where: { id: data.sessionId, workspaceId, status: "open" }, include: { movements: true } });
    if (!session) throw new Error("Aucune session de caisse ouverte pour cette conversion.");
    const balances = session.openingBalances && typeof session.openingBalances === "object" ? Object.fromEntries(Object.entries(session.openingBalances).map(([key, value]) => [key, Number(value || 0)])) : { [session.currency || "USD"]: Number(session.openingBalance || 0) };
    for (const movement of session.movements) {
      const currency = movement.currency || session.currency || "USD";
      balances[currency] = Number(balances[currency] || 0) + (movement.type === "in" ? Number(movement.amount) : -Number(movement.amount));
    }
    if (Number(balances[sourceCurrency] || 0) + 0.005 < sourceAmount) {
      const error = new Error(`Solde insuffisant en ${sourceCurrency}. Disponible : ${Number(balances[sourceCurrency] || 0).toFixed(2)} ${sourceCurrency}.`);
      error.code = "CASH_INSUFFICIENT_FUNDS";
      throw error;
    }
    const conversion = await tx.cashCurrencyConversion.create({ data: { workspaceId, sessionId: session.id, userId, sourceCurrency, sourceAmount: new Prisma.Decimal(sourceAmount.toFixed(2)), targetCurrency, targetAmount: new Prisma.Decimal(targetAmount.toFixed(2)), exchangeRate: new Prisma.Decimal(exchangeRate.toFixed(6)), description } });
    await tx.cashRegisterMovement.createMany({ data: [
      { workspaceId, sessionId: session.id, userId, type: "out", amount: new Prisma.Decimal(sourceAmount.toFixed(2)), currency: sourceCurrency, conversionId: conversion.id, description: `${description} · Conversion vers ${targetCurrency}` },
      { workspaceId, sessionId: session.id, userId, type: "in", amount: new Prisma.Decimal(targetAmount.toFixed(2)), currency: targetCurrency, conversionId: conversion.id, description: `${description} · Conversion depuis ${sourceCurrency}` }
    ] });
    return { ...conversion, sourceAmount, targetAmount, exchangeRate, createdAt: conversion.createdAt.toISOString() };
  });
}

module.exports = { createCashCurrencyConversion };
