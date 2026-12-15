CREATE TABLE "CashCurrencyConversion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceCurrency" TEXT NOT NULL,
    "sourceAmount" DECIMAL NOT NULL,
    "targetCurrency" TEXT NOT NULL,
    "targetAmount" DECIMAL NOT NULL,
    "exchangeRate" DECIMAL NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CashCurrencyConversion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CashCurrencyConversion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CashCurrencyConversion_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "CashRegisterSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CashCurrencyConversion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CashCurrencyConversion_workspaceId_createdAt_idx" ON "CashCurrencyConversion"("workspaceId", "createdAt");
CREATE INDEX "CashCurrencyConversion_sessionId_createdAt_idx" ON "CashCurrencyConversion"("sessionId", "createdAt");
ALTER TABLE "CashRegisterMovement" ADD COLUMN "conversionId" TEXT;
CREATE INDEX "CashRegisterMovement_conversionId_idx" ON "CashRegisterMovement"("conversionId");
ALTER TABLE "CashRegisterMovement" ADD CONSTRAINT "CashRegisterMovement_conversionId_fkey" FOREIGN KEY ("conversionId") REFERENCES "CashCurrencyConversion" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
