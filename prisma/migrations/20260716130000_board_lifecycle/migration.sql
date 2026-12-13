ALTER TABLE "kanban_items"
  ADD COLUMN "dueDate" TIMESTAMP(3),
  ADD COLUMN "completedAt" TIMESTAMP(3),
  ADD COLUMN "archivedAt" TIMESTAMP(3);

UPDATE "kanban_items"
SET "status" = CASE
  WHEN "status" = 'PLANNED' THEN 'TODO'
  WHEN "status" = 'ALMOST_READY' THEN 'IN_REVIEW'
  ELSE "status"
END;

UPDATE "kanban_items"
SET "completedAt" = "updatedAt"
WHERE "status" = 'DONE' AND "completedAt" IS NULL;

WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "scope", COALESCE("ownerId", ''), "status"
      ORDER BY "position" ASC, "updatedAt" ASC, "id" ASC
    ) - 1 AS next_position
  FROM "kanban_items"
)
UPDATE "kanban_items" AS item
SET "position" = ranked.next_position
FROM ranked
WHERE item."id" = ranked."id";

CREATE INDEX "kanban_items_scope_ownerId_archivedAt_status_position_idx"
  ON "kanban_items"("scope", "ownerId", "archivedAt", "status", "position");
CREATE INDEX "kanban_items_scope_archivedAt_status_position_idx"
  ON "kanban_items"("scope", "archivedAt", "status", "position");
CREATE INDEX "kanban_items_assigneeId_archivedAt_idx"
  ON "kanban_items"("assigneeId", "archivedAt");
CREATE INDEX "kanban_items_completedAt_idx"
  ON "kanban_items"("completedAt");
