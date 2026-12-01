-- Repair databases where the multi-workspace ReceiptCounter migration added
-- workspaceId but did not add the Prisma id primary key.
ALTER TABLE "ReceiptCounter" ADD COLUMN IF NOT EXISTS "id" TEXT;

UPDATE "ReceiptCounter"
SET "id" = 'counter_receipt_' || COALESCE("workspaceId", 'legacy') || '_' || "year"
WHERE "id" IS NULL;

ALTER TABLE "ReceiptCounter" ALTER COLUMN "id" SET NOT NULL;

DO $$
DECLARE
  primary_key_name TEXT;
BEGIN
  SELECT constraint_name
  INTO primary_key_name
  FROM information_schema.table_constraints
  WHERE table_schema = current_schema()
    AND table_name = 'ReceiptCounter'
    AND constraint_type = 'PRIMARY KEY';

  IF primary_key_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE "ReceiptCounter" DROP CONSTRAINT %I', primary_key_name);
  END IF;

  ALTER TABLE "ReceiptCounter" ADD CONSTRAINT "ReceiptCounter_pkey" PRIMARY KEY ("id");
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "ReceiptCounter_workspaceId_year_key"
  ON "ReceiptCounter"("workspaceId", "year");
