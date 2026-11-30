ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "InvoiceCounter" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "Proforma" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "ProformaCounter" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "DeliveryNote" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "DeliveryNoteCounter" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "OrderCounter" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "CashRegisterSession" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "CashRegisterMovement" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "Receipt" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "ReceiptCounter" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "CashDisbursement" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "CashDisbursementCounter" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "CashDeposit" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "CashDepositCounter" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "NeedRequest" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "NeedRequestCounter" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "workspaceId" TEXT;

UPDATE "Client" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "Invoice" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "InvoiceCounter" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "Proforma" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "ProformaCounter" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "DeliveryNote" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "DeliveryNoteCounter" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "Order" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "OrderCounter" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "CashRegisterSession" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "CashRegisterMovement" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "Payment" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "Receipt" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "ReceiptCounter" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "CashDisbursement" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "CashDisbursementCounter" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "CashDeposit" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "CashDepositCounter" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "NeedRequest" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "NeedRequestCounter" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;
UPDATE "AuditLog" SET "workspaceId" = 'bureau_main' WHERE "workspaceId" IS NULL;

DROP INDEX IF EXISTS "InvoiceCounter_workspaceId_prefix_year_key";

UPDATE "InvoiceCounter" AS target
SET "currentSequence" = source."currentSequence"
FROM (
    SELECT "workspaceId", MAX("currentSequence") AS "currentSequence"
    FROM "InvoiceCounter"
    GROUP BY "workspaceId"
) AS source
WHERE target."workspaceId" = source."workspaceId"
  AND target."id" = (
    SELECT MIN(candidate."id")
    FROM "InvoiceCounter" AS candidate
    WHERE candidate."workspaceId" = source."workspaceId"
  );

DELETE FROM "InvoiceCounter" AS duplicate
WHERE duplicate."id" NOT IN (
    SELECT MIN(candidate."id")
    FROM "InvoiceCounter" AS candidate
    GROUP BY candidate."workspaceId"
);

UPDATE "InvoiceCounter" AS counter
SET "currentSequence" = GREATEST(
    counter."currentSequence",
    COALESCE((
        SELECT MAX((regexp_match(invoice."number", '(?:[A-Z0-9]+-[0-9]{4}-|[0-9]{4}-[0-9]{2}-)([0-9]+)$'))[1]::INTEGER)
        FROM "Invoice" AS invoice
        WHERE invoice."workspaceId" = counter."workspaceId"
    ), 0)
);

ALTER TABLE "InvoiceCounter" DROP COLUMN "prefix";
ALTER TABLE "InvoiceCounter" DROP COLUMN "year";
CREATE UNIQUE INDEX "InvoiceCounter_workspaceId_key" ON "InvoiceCounter"("workspaceId");
