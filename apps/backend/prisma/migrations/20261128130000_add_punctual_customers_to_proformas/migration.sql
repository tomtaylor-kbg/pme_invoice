ALTER TABLE "Proforma" ADD COLUMN "customerName" TEXT;
ALTER TABLE "Proforma" ADD COLUMN "customerCompany" TEXT;
ALTER TABLE "Proforma" ADD COLUMN "customerEmail" TEXT;
ALTER TABLE "Proforma" ADD COLUMN "customerPhone" TEXT;
ALTER TABLE "Proforma" ADD COLUMN "customerAddress" TEXT;
ALTER TABLE "Proforma" ALTER COLUMN "clientId" DROP NOT NULL;
ALTER TABLE "Proforma" DROP CONSTRAINT "Proforma_clientId_fkey";
ALTER TABLE "Proforma"
  ADD CONSTRAINT "Proforma_clientId_fkey"
  FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
