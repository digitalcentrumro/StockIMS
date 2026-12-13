ALTER TABLE "license_products"
  ADD COLUMN "imagePath" TEXT,
  ADD COLUMN "imageFileName" TEXT,
  ADD COLUMN "imageMimeType" TEXT,
  ADD COLUMN "archived" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "license_assignments" ADD COLUMN "assignedById" TEXT;
CREATE INDEX "license_assignments_assignedById_idx" ON "license_assignments"("assignedById");
ALTER TABLE "license_assignments"
  ADD CONSTRAINT "license_assignments_assignedById_fkey"
  FOREIGN KEY ("assignedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
