ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "paymentStatus" TEXT NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS "paidAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "paidById" TEXT,
  ADD COLUMN IF NOT EXISTS "releasedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "releasedById" TEXT,
  ADD COLUMN IF NOT EXISTS "completedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "completedById" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deliveredById" TEXT;

CREATE INDEX IF NOT EXISTS "Order_workspaceId_paymentStatus_idx" ON "Order"("workspaceId", "paymentStatus");

UPDATE "Order" o
SET "paymentStatus" = 'paid', "paidAt" = COALESCE(i."updatedAt", o."updatedAt")
FROM "Invoice" i
WHERE i."orderId" = o."id" AND i."status" = 'paid' AND o."paymentStatus" = 'unpaid';
