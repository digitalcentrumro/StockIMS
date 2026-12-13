CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE "employees" ADD COLUMN "searchText" TEXT NOT NULL DEFAULT '';

UPDATE "employees"
SET "searchText" = lower(unaccent(concat_ws(' ',
  "name",
  "jobTitle",
  "department",
  "requestTicket",
  "offboardingTicket",
  "entity"
)));

CREATE OR REPLACE FUNCTION stockims_employee_search_text()
RETURNS trigger AS $$
BEGIN
  NEW."searchText" := lower(unaccent(concat_ws(' ',
    NEW."name",
    NEW."jobTitle",
    NEW."department",
    NEW."requestTicket",
    NEW."offboardingTicket",
    NEW."entity"
  )));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER employee_search_text_trigger
BEFORE INSERT OR UPDATE OF "name", "jobTitle", "department", "requestTicket", "offboardingTicket", "entity"
ON "employees"
FOR EACH ROW EXECUTE FUNCTION stockims_employee_search_text();

CREATE INDEX "employees_searchText_idx" ON "employees"("searchText");
CREATE INDEX "employees_searchText_trgm_idx" ON "employees" USING gin ("searchText" gin_trgm_ops);

CREATE TABLE "user_lookup_history" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "context" TEXT NOT NULL DEFAULT 'default',
  "selectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_lookup_history_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "user_lookup_history_userId_entityType_entityId_context_key"
ON "user_lookup_history"("userId", "entityType", "entityId", "context");

CREATE INDEX "user_lookup_history_userId_entityType_context_selectedAt_idx"
ON "user_lookup_history"("userId", "entityType", "context", "selectedAt");

ALTER TABLE "user_lookup_history"
ADD CONSTRAINT "user_lookup_history_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "inventory_consumables" ADD COLUMN "isLowStock" BOOLEAN NOT NULL DEFAULT false;
UPDATE "inventory_consumables" SET "isLowStock" = ("quantity" <= "minimumStock");
CREATE OR REPLACE FUNCTION stockims_consumable_low_stock()
RETURNS trigger AS $$
BEGIN
  NEW."isLowStock" := (NEW."quantity" <= NEW."minimumStock");
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER consumable_low_stock_trigger
BEFORE INSERT OR UPDATE OF "quantity", "minimumStock" ON "inventory_consumables"
FOR EACH ROW EXECUTE FUNCTION stockims_consumable_low_stock();
CREATE INDEX "inventory_consumables_isLowStock_idx" ON "inventory_consumables"("isLowStock");

CREATE TABLE "equipment_recoveries" (
  "id" TEXT NOT NULL,
  "equipmentId" TEXT NOT NULL,
  "fromEmployeeId" TEXT NOT NULL,
  "recoveryType" TEXT NOT NULL,
  "toOfficeId" TEXT,
  "toEmployeeId" TEXT,
  "offboardingTicket" TEXT,
  "recoveredById" TEXT,
  "recoveryDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "equipment_recoveries_pkey" PRIMARY KEY ("id")
);

INSERT INTO "equipment_recoveries" (
  "id", "equipmentId", "fromEmployeeId", "recoveryType", "toOfficeId",
  "toEmployeeId", "offboardingTicket", "recoveredById", "recoveryDate", "createdAt"
)
SELECT
  a."id", a."entityId", d.details->>'fromEmployeeId',
  COALESCE(d.details->>'recoveryType', 'office'),
  CASE WHEN EXISTS (SELECT 1 FROM "offices" o WHERE o."id" = d.details->>'toOfficeId') THEN NULLIF(d.details->>'toOfficeId', '') END,
  CASE WHEN EXISTS (SELECT 1 FROM "employees" destination WHERE destination."id" = d.details->>'toEmployeeId') THEN NULLIF(d.details->>'toEmployeeId', '') END,
  NULLIF(d.details->>'offboardingTicket', ''), a."userId", a."createdAt", a."createdAt"
FROM "audit_logs" a
CROSS JOIN LATERAL (SELECT a."details"::jsonb AS details) d
JOIN "equipment" e ON e."id" = a."entityId"
JOIN "employees" employee ON employee."id" = d.details->>'fromEmployeeId'
WHERE a."action" = 'RECOVER'
  AND a."entity" = 'Equipment'
  AND a."entityId" IS NOT NULL
  AND a."details" IS NOT NULL
  AND a."details" ~ '^\s*\{';

CREATE INDEX "equipment_recoveries_equipmentId_idx" ON "equipment_recoveries"("equipmentId");
CREATE INDEX "equipment_recoveries_fromEmployeeId_idx" ON "equipment_recoveries"("fromEmployeeId");
CREATE INDEX "equipment_recoveries_toOfficeId_idx" ON "equipment_recoveries"("toOfficeId");
CREATE INDEX "equipment_recoveries_toEmployeeId_idx" ON "equipment_recoveries"("toEmployeeId");
CREATE INDEX "equipment_recoveries_recoveredById_idx" ON "equipment_recoveries"("recoveredById");
CREATE INDEX "equipment_recoveries_recoveryType_idx" ON "equipment_recoveries"("recoveryType");
CREATE INDEX "equipment_recoveries_recoveryDate_idx" ON "equipment_recoveries"("recoveryDate");

ALTER TABLE "equipment_recoveries" ADD CONSTRAINT "equipment_recoveries_equipmentId_fkey"
  FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "equipment_recoveries" ADD CONSTRAINT "equipment_recoveries_fromEmployeeId_fkey"
  FOREIGN KEY ("fromEmployeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "equipment_recoveries" ADD CONSTRAINT "equipment_recoveries_toOfficeId_fkey"
  FOREIGN KEY ("toOfficeId") REFERENCES "offices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "equipment_recoveries" ADD CONSTRAINT "equipment_recoveries_toEmployeeId_fkey"
  FOREIGN KEY ("toEmployeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "equipment_recoveries" ADD CONSTRAINT "equipment_recoveries_recoveredById_fkey"
  FOREIGN KEY ("recoveredById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
