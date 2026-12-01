-- Repair legacy counter tables that may have received workspaceId without
-- the id primary key required by the current Prisma schema.
DO $$
DECLARE
  target_table TEXT;
  primary_key_name TEXT;
BEGIN
  FOREACH target_table IN ARRAY ARRAY[
    'ProformaCounter',
    'DeliveryNoteCounter',
    'CashDisbursementCounter',
    'CashDepositCounter',
    'NeedRequestCounter'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS "id" TEXT', target_table);
    EXECUTE format(
      'UPDATE %I SET "id" = ''counter_'' || lower(regexp_replace(%L, ''Counter$'', '''')) || ''_'' || COALESCE("workspaceId", ''legacy'') || ''_'' || "year" WHERE "id" IS NULL',
      target_table,
      target_table
    );
    EXECUTE format('ALTER TABLE %I ALTER COLUMN "id" SET NOT NULL', target_table);

    primary_key_name := NULL;
    SELECT constraint_name
    INTO primary_key_name
    FROM information_schema.table_constraints
    WHERE table_schema = current_schema()
      AND table_name = target_table
      AND constraint_type = 'PRIMARY KEY';

    IF primary_key_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', target_table, primary_key_name);
    END IF;

    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I PRIMARY KEY ("id")', target_table, target_table || '_pkey');
    EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS %I ON %I("workspaceId", "year")', target_table || '_workspaceId_year_key', target_table);
  END LOOP;
END $$;
