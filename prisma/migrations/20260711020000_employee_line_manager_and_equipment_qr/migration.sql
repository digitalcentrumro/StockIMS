ALTER TABLE "employees" ADD COLUMN "lineManager" TEXT;

CREATE TABLE "equipment_qr_groups" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "equipment_qr_groups_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "equipment" ADD COLUMN "qrGeneratedAt" TIMESTAMP(3), ADD COLUMN "qrGroupId" TEXT;
CREATE UNIQUE INDEX "equipment_qr_groups_token_key" ON "equipment_qr_groups"("token");
CREATE INDEX "equipment_qr_groups_createdAt_idx" ON "equipment_qr_groups"("createdAt");
CREATE INDEX "equipment_qrGeneratedAt_idx" ON "equipment"("qrGeneratedAt");
CREATE INDEX "equipment_qrGroupId_idx" ON "equipment"("qrGroupId");
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_qrGroupId_fkey" FOREIGN KEY ("qrGroupId") REFERENCES "equipment_qr_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;
