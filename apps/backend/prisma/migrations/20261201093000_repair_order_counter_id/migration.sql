ALTER TABLE "OrderCounter" ADD COLUMN IF NOT EXISTS "id" TEXT;

UPDATE "OrderCounter"
SET "id" = 'counter_order_' || "year"
WHERE "id" IS NULL;

ALTER TABLE "OrderCounter" ALTER COLUMN "id" SET NOT NULL;

DO $$
DECLARE
  primary_key_name TEXT;
BEGIN
  SELECT constraint_name
  INTO primary_key_name
  FROM information_schema.table_constraints
  WHERE table_schema = current_schema()
    AND table_name = 'OrderCounter'
    AND constraint_type = 'PRIMARY KEY';

  IF primary_key_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE "OrderCounter" DROP CONSTRAINT %I', primary_key_name);
  END IF;

  ALTER TABLE "OrderCounter" ADD CONSTRAINT "OrderCounter_pkey" PRIMARY KEY ("id");
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "OrderCounter_workspaceId_year_key"
  ON "OrderCounter"("workspaceId", "year");
