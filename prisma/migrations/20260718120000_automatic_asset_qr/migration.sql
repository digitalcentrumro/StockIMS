-- Every physical equipment/accessory record owns a stable QR identity as soon as
-- it enters inventory. Existing records are activated in place; inventory and
-- assignment data are not regenerated or otherwise changed.
ALTER TABLE "equipment"
  ALTER COLUMN "qrGeneratedAt" SET DEFAULT CURRENT_TIMESTAMP;

UPDATE "equipment"
SET "qrGeneratedAt" = COALESCE("qrGeneratedAt", "createdAt");

ALTER TABLE "inventory_accessories"
  ADD COLUMN "publicQrToken" TEXT,
  ADD COLUMN "qrGeneratedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "inventory_accessories"
SET "publicQrToken" = 'aqr_mig_' || lower(regexp_replace("id", '[^a-zA-Z0-9]', '', 'g'))
WHERE "publicQrToken" IS NULL;

ALTER TABLE "inventory_accessories"
  ALTER COLUMN "publicQrToken" SET NOT NULL,
  ALTER COLUMN "publicQrToken" SET DEFAULT ('aqr_' || md5(random()::text || clock_timestamp()::text));

CREATE UNIQUE INDEX "inventory_accessories_publicQrToken_key"
  ON "inventory_accessories"("publicQrToken");
CREATE INDEX "inventory_accessories_publicQrToken_idx"
  ON "inventory_accessories"("publicQrToken");
CREATE INDEX "inventory_accessories_qrGeneratedAt_idx"
  ON "inventory_accessories"("qrGeneratedAt");
