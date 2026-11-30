ALTER TABLE "WorkspaceSetting" ALTER COLUMN "defaultCurrency" SET DEFAULT 'USD';
UPDATE "WorkspaceSetting" SET "defaultCurrency" = 'USD' WHERE "defaultCurrency" = 'EUR';
