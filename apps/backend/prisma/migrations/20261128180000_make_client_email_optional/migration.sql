ALTER TABLE "Client" ALTER COLUMN "email" DROP NOT NULL;
UPDATE "Client" SET "email" = NULL WHERE BTRIM("email") = '';
