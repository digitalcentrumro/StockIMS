ALTER TABLE "accessory_assignments"
ADD COLUMN "requestTicket" TEXT;

UPDATE "accessory_assignments"
SET
  "requestTicket" = "notes",
  "notes" = NULL
WHERE "notes" ~* '^[A-Z][A-Z0-9_]*-[0-9]+$';

CREATE INDEX "accessory_assignments_requestTicket_idx"
ON "accessory_assignments"("requestTicket");
