ALTER TABLE "Receipt" ADD COLUMN "customerName" TEXT;
ALTER TABLE "Receipt" ADD COLUMN "customerCompany" TEXT;
ALTER TABLE "Receipt" ADD COLUMN "customerEmail" TEXT;
ALTER TABLE "Receipt" ADD COLUMN "customerPhone" TEXT;
ALTER TABLE "Receipt" ADD COLUMN "customerAddress" TEXT;

-- Preserve the historical identity on documents before removing legacy CRM rows
-- that were incorrectly created for one-off customers.
UPDATE "Invoice" i
SET "customerName" = COALESCE(i."customerName", NULLIF(BTRIM(CONCAT_WS(' ', c."firstName", c."lastName")), '')),
    "customerCompany" = COALESCE(i."customerCompany", c."company"),
    "customerEmail" = COALESCE(i."customerEmail", NULLIF(c."email", '')),
    "customerPhone" = COALESCE(i."customerPhone", c."phone")
FROM "Client" c
WHERE i."clientId" = c."id"
  AND (c."lastName" = 'Ponctuel' OR c."email" LIKE '%@local.invalid');

UPDATE "Order" o
SET "customerName" = COALESCE(o."customerName", NULLIF(BTRIM(CONCAT_WS(' ', c."firstName", c."lastName")), '')),
    "customerCompany" = COALESCE(o."customerCompany", c."company"),
    "customerEmail" = COALESCE(o."customerEmail", NULLIF(c."email", '')),
    "customerPhone" = COALESCE(o."customerPhone", c."phone")
FROM "Client" c
WHERE o."clientId" = c."id"
  AND (c."lastName" = 'Ponctuel' OR c."email" LIKE '%@local.invalid');

UPDATE "Proforma" p
SET "customerName" = COALESCE(p."customerName", NULLIF(BTRIM(CONCAT_WS(' ', c."firstName", c."lastName")), '')),
    "customerCompany" = COALESCE(p."customerCompany", c."company"),
    "customerEmail" = COALESCE(p."customerEmail", NULLIF(c."email", '')),
    "customerPhone" = COALESCE(p."customerPhone", c."phone")
FROM "Client" c
WHERE p."clientId" = c."id"
  AND (c."lastName" = 'Ponctuel' OR c."email" LIKE '%@local.invalid');

UPDATE "DeliveryNote" d
SET "customerName" = COALESCE(d."customerName", NULLIF(BTRIM(CONCAT_WS(' ', c."firstName", c."lastName")), '')),
    "customerCompany" = COALESCE(d."customerCompany", c."company"),
    "customerEmail" = COALESCE(d."customerEmail", NULLIF(c."email", '')),
    "customerPhone" = COALESCE(d."customerPhone", c."phone")
FROM "Client" c
WHERE d."clientId" = c."id"
  AND (c."lastName" = 'Ponctuel' OR c."email" LIKE '%@local.invalid');

UPDATE "Receipt" r
SET "customerName" = NULLIF(BTRIM(CONCAT_WS(' ', c."firstName", c."lastName")), ''),
    "customerCompany" = c."company",
    "customerEmail" = NULLIF(c."email", ''),
    "customerPhone" = c."phone"
FROM "Client" c
WHERE r."clientId" = c."id"
  AND (c."lastName" = 'Ponctuel' OR c."email" LIKE '%@local.invalid');

UPDATE "Invoice" i
SET "clientId" = NULL
WHERE EXISTS (SELECT 1 FROM "Client" c WHERE c."id" = i."clientId" AND (c."lastName" = 'Ponctuel' OR c."email" LIKE '%@local.invalid'));
UPDATE "Order" o
SET "clientId" = NULL
WHERE EXISTS (SELECT 1 FROM "Client" c WHERE c."id" = o."clientId" AND (c."lastName" = 'Ponctuel' OR c."email" LIKE '%@local.invalid'));
UPDATE "Proforma" p
SET "clientId" = NULL
WHERE EXISTS (SELECT 1 FROM "Client" c WHERE c."id" = p."clientId" AND (c."lastName" = 'Ponctuel' OR c."email" LIKE '%@local.invalid'));
UPDATE "DeliveryNote" d
SET "clientId" = NULL
WHERE EXISTS (SELECT 1 FROM "Client" c WHERE c."id" = d."clientId" AND (c."lastName" = 'Ponctuel' OR c."email" LIKE '%@local.invalid'));
UPDATE "Receipt" r
SET "clientId" = NULL
WHERE EXISTS (SELECT 1 FROM "Client" c WHERE c."id" = r."clientId" AND (c."lastName" = 'Ponctuel' OR c."email" LIKE '%@local.invalid'));

DELETE FROM "Client"
WHERE "lastName" = 'Ponctuel' OR "email" LIKE '%@local.invalid';
