ALTER TABLE "DeliveryNote" ADD COLUMN "customerName" TEXT;
ALTER TABLE "DeliveryNote" ADD COLUMN "customerCompany" TEXT;
ALTER TABLE "DeliveryNote" ADD COLUMN "customerEmail" TEXT;
ALTER TABLE "DeliveryNote" ADD COLUMN "customerPhone" TEXT;
ALTER TABLE "DeliveryNote" ADD COLUMN "customerAddress" TEXT;
ALTER TABLE "DeliveryNote" ALTER COLUMN "clientId" DROP NOT NULL;
ALTER TABLE "DeliveryNote" DROP CONSTRAINT "DeliveryNote_clientId_fkey";
ALTER TABLE "DeliveryNote" ADD CONSTRAINT "DeliveryNote_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
