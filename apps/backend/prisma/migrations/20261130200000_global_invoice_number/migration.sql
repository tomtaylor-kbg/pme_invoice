DROP INDEX IF EXISTS "InvoiceCounter_workspaceId_prefix_year_key";

UPDATE "InvoiceCounter" AS target
SET "currentSequence" = source."currentSequence"
FROM (
    SELECT "workspaceId", MAX("currentSequence") AS "currentSequence"
    FROM "InvoiceCounter"
    GROUP BY "workspaceId"
) AS source
WHERE target."workspaceId" = source."workspaceId"
  AND target."id" = (
    SELECT MIN(candidate."id")
    FROM "InvoiceCounter" AS candidate
    WHERE candidate."workspaceId" = source."workspaceId"
  );

DELETE FROM "InvoiceCounter" AS duplicate
WHERE duplicate."id" NOT IN (
    SELECT MIN(candidate."id")
    FROM "InvoiceCounter" AS candidate
    GROUP BY candidate."workspaceId"
);

UPDATE "InvoiceCounter" AS counter
SET "currentSequence" = GREATEST(
    counter."currentSequence",
    COALESCE((
        SELECT MAX((regexp_match(invoice."number", '(?:[A-Z0-9]+-[0-9]{4}-|[0-9]{4}-[0-9]{2}-)([0-9]+)$'))[1]::INTEGER)
        FROM "Invoice" AS invoice
        WHERE invoice."workspaceId" = counter."workspaceId"
    ), 0)
);

ALTER TABLE "InvoiceCounter" DROP COLUMN "prefix";
ALTER TABLE "InvoiceCounter" DROP COLUMN "year";
CREATE UNIQUE INDEX "InvoiceCounter_workspaceId_key" ON "InvoiceCounter"("workspaceId");
