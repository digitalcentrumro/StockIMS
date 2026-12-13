ALTER TABLE "maintenance_records"
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "deletedBy" TEXT;

CREATE INDEX "maintenance_records_deletedAt_idx" ON "maintenance_records"("deletedAt");
