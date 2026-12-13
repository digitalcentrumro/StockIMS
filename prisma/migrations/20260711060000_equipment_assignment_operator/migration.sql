ALTER TABLE "equipment_assignments" ADD COLUMN "assignedBy" TEXT;

UPDATE "equipment_assignments" AS assignment
SET "assignedBy" = audit."userId"
FROM "audit_logs" AS audit
WHERE audit."entity" = 'Assignment'
  AND audit."action" = 'ASSIGN'
  AND audit."entityId" = assignment."id"
  AND assignment."assignedBy" IS NULL;

CREATE INDEX "equipment_assignments_assignedBy_idx" ON "equipment_assignments"("assignedBy");
