ALTER TABLE "Receipt" ALTER COLUMN "clientId" DROP NOT NULL;
ALTER TABLE "Receipt" DROP CONSTRAINT "Receipt_clientId_fkey";
ALTER TABLE "Receipt"
  ADD CONSTRAINT "Receipt_clientId_fkey"
  FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
