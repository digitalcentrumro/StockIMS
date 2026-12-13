CREATE TABLE "inventory_change_index" (
  "id" TEXT NOT NULL,
  "auditLogId" TEXT NOT NULL,
  "groupKey" TEXT NOT NULL,
  "officeId" TEXT NOT NULL,
  "officeName" TEXT NOT NULL,
  "normalizedEntity" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "changeDate" TIMESTAMP(3) NOT NULL,
  "searchText" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "inventory_change_index_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "inventory_change_index_auditLogId_key" ON "inventory_change_index"("auditLogId");
CREATE INDEX "inventory_change_index_groupKey_changeDate_idx" ON "inventory_change_index"("groupKey", "changeDate");
CREATE INDEX "inventory_change_index_officeId_changeDate_idx" ON "inventory_change_index"("officeId", "changeDate");
CREATE INDEX "inventory_change_index_action_changeDate_idx" ON "inventory_change_index"("action", "changeDate");
CREATE INDEX "inventory_change_index_normalizedEntity_action_changeDate_idx" ON "inventory_change_index"("normalizedEntity", "action", "changeDate");
CREATE INDEX "inventory_change_index_changeDate_idx" ON "inventory_change_index"("changeDate");
CREATE INDEX "inventory_change_index_searchText_idx" ON "inventory_change_index"("searchText");
CREATE INDEX "inventory_change_index_searchText_trgm_idx" ON "inventory_change_index" USING gin ("searchText" gin_trgm_ops);

ALTER TABLE "inventory_change_index"
ADD CONSTRAINT "inventory_change_index_auditLogId_fkey"
FOREIGN KEY ("auditLogId") REFERENCES "audit_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION stockims_refresh_inventory_change_index()
RETURNS trigger AS $$
DECLARE
  d JSONB := '{}'::jsonb;
  v_office_id TEXT;
  v_office_name TEXT;
  v_employee_id TEXT;
  v_equipment_id TEXT;
  v_equipment_type_id TEXT;
  v_item_name TEXT;
  v_identifier TEXT;
  v_user_name TEXT;
  v_normalized_entity TEXT;
  v_employee_key TEXT := '';
  v_group_key TEXT;
  v_relevant BOOLEAN := FALSE;
  v_has_update_diff BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "inventory_change_index" WHERE "auditLogId" = OLD."id";
    RETURN OLD;
  END IF;

  IF NEW."details" IS NOT NULL THEN
    BEGIN
      d := NEW."details"::jsonb;
    EXCEPTION WHEN OTHERS THEN
      d := '{}'::jsonb;
    END;
  END IF;

  v_relevant :=
    (NEW."entity" = 'Equipment' AND NEW."action" IN ('CREATE', 'UPDATE', 'DELETE', 'RECOVER'))
    OR NEW."entity" IN ('InventoryAccessory', 'InventoryConsumable', 'InventoryComponent', 'License', 'NetworkingEquipment')
    OR (NEW."entity" = 'Assignment' AND NEW."action" = 'ASSIGN')
    OR NEW."entity" = 'Transfer';

  IF NEW."entity" = 'Equipment' AND jsonb_typeof(d->'configKeys') = 'array' AND d ? 'name' THEN
    v_relevant := FALSE;
  END IF;

  IF NEW."entity" = 'Equipment' AND NEW."action" = 'UPDATE' THEN
    v_has_update_diff :=
      (d->>'oldSerialNumber' IS DISTINCT FROM d->>'serialNumber' AND (d ? 'oldSerialNumber' OR d ? 'serialNumber')) OR
      (d->>'oldImei' IS DISTINCT FROM d->>'imei' AND (d ? 'oldImei' OR d ? 'imei')) OR
      (d->>'oldOfficeId' IS DISTINCT FROM d->>'officeId' AND (d ? 'oldOfficeId' OR d ? 'officeId')) OR
      (d->>'oldStatus' IS DISTINCT FROM d->>'newStatus' AND (d ? 'oldStatus' OR d ? 'newStatus')) OR
      (d->>'oldLifecycleStartDate' IS DISTINCT FROM d->>'lifecycleStartDate' AND (d ? 'oldLifecycleStartDate' OR d ? 'lifecycleStartDate')) OR
      (d->>'oldCpu' IS DISTINCT FROM d->>'cpu' AND (d ? 'oldCpu' OR d ? 'cpu')) OR
      (d->>'oldRam' IS DISTINCT FROM d->>'ram' AND (d ? 'oldRam' OR d ? 'ram')) OR
      (d->>'oldStorage' IS DISTINCT FROM d->>'storage' AND (d ? 'oldStorage' OR d ? 'storage')) OR
      (d->>'oldGpu' IS DISTINCT FROM d->>'gpu' AND (d ? 'oldGpu' OR d ? 'gpu')) OR
      (d->>'oldCustomCpu' IS DISTINCT FROM d->>'customCpu' AND (d ? 'oldCustomCpu' OR d ? 'customCpu')) OR
      (d->>'oldCustomRam' IS DISTINCT FROM d->>'customRam' AND (d ? 'oldCustomRam' OR d ? 'customRam')) OR
      (d->>'oldCustomStorage' IS DISTINCT FROM d->>'customStorage' AND (d ? 'oldCustomStorage' OR d ? 'customStorage')) OR
      (d->>'oldCustomGpu' IS DISTINCT FROM d->>'customGpu' AND (d ? 'oldCustomGpu' OR d ? 'customGpu'));
    v_relevant := v_relevant AND v_has_update_diff;
  END IF;

  IF NOT v_relevant THEN
    DELETE FROM "inventory_change_index" WHERE "auditLogId" = NEW."id";
    RETURN NEW;
  END IF;

  v_normalized_entity := CASE WHEN NEW."entity" IN ('Assignment', 'Transfer') THEN 'Equipment' ELSE NEW."entity" END;
  v_employee_id := COALESCE(d->>'employeeId', d->>'toEmployeeId', d->>'fromEmployeeId');
  v_equipment_id := COALESCE(d->>'equipmentId', CASE WHEN NEW."entity" = 'Equipment' THEN NEW."entityId" END);
  v_equipment_type_id := d->>'equipmentTypeId';
  v_office_id := COALESCE(NULLIF(d->>'officeId', ''), NULLIF(d->>'toOfficeId', ''), NULLIF(d->>'oldOfficeId', ''));

  IF v_office_id IS NULL AND v_employee_id IS NOT NULL THEN
    SELECT "officeId" INTO v_office_id FROM "employees" WHERE "id" = v_employee_id;
  END IF;
  IF v_office_id IS NULL AND v_equipment_id IS NOT NULL THEN
    SELECT "officeId", "equipmentTypeId", COALESCE("assetTag", "serialNumber", "imei")
      INTO v_office_id, v_equipment_type_id, v_identifier
      FROM "equipment" WHERE "id" = v_equipment_id;
  END IF;
  IF v_office_id IS NULL AND NEW."entity" = 'InventoryAccessory' THEN
    SELECT "officeId", "name", COALESCE("assetTag", "serialNumber") INTO v_office_id, v_item_name, v_identifier FROM "inventory_accessories" WHERE "id" = NEW."entityId";
  ELSIF v_office_id IS NULL AND NEW."entity" = 'InventoryConsumable' THEN
    SELECT "officeId", "name", "assetTag" INTO v_office_id, v_item_name, v_identifier FROM "inventory_consumables" WHERE "id" = NEW."entityId";
  ELSIF v_office_id IS NULL AND NEW."entity" = 'InventoryComponent' THEN
    SELECT "officeId", "name", COALESCE("assetTag", "serialNumber") INTO v_office_id, v_item_name, v_identifier FROM "inventory_components" WHERE "id" = NEW."entityId";
  ELSIF v_office_id IS NULL AND NEW."entity" = 'NetworkingEquipment' THEN
    SELECT "officeId", "name", COALESCE("assetTag", "serialNumber") INTO v_office_id, v_item_name, v_identifier FROM "networking_equipment" WHERE "id" = NEW."entityId";
  END IF;

  v_office_name := COALESCE(
    NULLIF(d->>'officeName', ''), NULLIF(d->>'toOfficeName', ''), NULLIF(d->>'fromOfficeName', ''),
    NULLIF(d->>'destinationName', ''), NULLIF(d#>>'{office,name}', '')
  );
  IF v_office_name IS NULL AND v_office_id IS NOT NULL THEN
    SELECT "name" INTO v_office_name FROM "offices" WHERE "id" = v_office_id;
  END IF;
  IF NEW."entity" = 'License' AND v_office_id IS NULL THEN
    v_office_id := 'GLOBAL_INVENTORY';
    v_office_name := 'Global Inventory';
  END IF;
  v_office_id := COALESCE(v_office_id, v_office_name, 'UNKNOWN');
  v_office_name := COALESCE(v_office_name, 'Unknown');

  IF v_item_name IS NULL AND v_equipment_type_id IS NOT NULL THEN
    SELECT "name" INTO v_item_name FROM "equipment_types" WHERE "id" = v_equipment_type_id;
  END IF;
  IF v_item_name IS NULL AND NEW."entity" = 'License' THEN
    SELECT COALESCE(lp."name", l."name"), l."licenseKey" INTO v_item_name, v_identifier
      FROM "licenses" l LEFT JOIN "license_products" lp ON lp."id" = l."productId" WHERE l."id" = NEW."entityId";
  END IF;
  v_item_name := COALESCE(v_item_name, d->>'name', d->>'productName', d->>'equipmentTypeName', d#>>'{equipmentType,name}');
  v_identifier := COALESCE(v_identifier, d->>'assetTag', d->>'serialNumber', d->>'imei', d->>'licenseKey');
  IF NEW."userId" IS NOT NULL THEN
    SELECT COALESCE("name", "username") INTO v_user_name FROM "users" WHERE "id" = NEW."userId";
  END IF;

  IF NEW."action" = 'ASSIGN' THEN v_employee_key := COALESCE(v_employee_id, ''); END IF;
  v_group_key := concat_ws('-', v_office_id, v_normalized_entity, NEW."action", to_char(NEW."createdAt", 'YYYY-MM-DD'), v_employee_key);

  INSERT INTO "inventory_change_index" (
    "id", "auditLogId", "groupKey", "officeId", "officeName", "normalizedEntity", "action", "changeDate", "searchText"
  ) VALUES (
    NEW."id", NEW."id", v_group_key, v_office_id, v_office_name, v_normalized_entity, NEW."action", NEW."createdAt",
    lower(unaccent(concat_ws(' ', v_office_name, NEW."action", v_normalized_entity, v_user_name, v_item_name, v_identifier, NEW."entityId", NEW."details")))
  )
  ON CONFLICT ("auditLogId") DO UPDATE SET
    "groupKey" = EXCLUDED."groupKey", "officeId" = EXCLUDED."officeId", "officeName" = EXCLUDED."officeName",
    "normalizedEntity" = EXCLUDED."normalizedEntity", "action" = EXCLUDED."action",
    "changeDate" = EXCLUDED."changeDate", "searchText" = EXCLUDED."searchText";

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER inventory_change_index_refresh_trigger
AFTER INSERT OR UPDATE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION stockims_refresh_inventory_change_index();

CREATE TRIGGER inventory_change_index_delete_trigger
AFTER DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION stockims_refresh_inventory_change_index();

-- Invoke the trigger once for existing audit rows so the report is immediately complete.
UPDATE "audit_logs" SET "id" = "id";
