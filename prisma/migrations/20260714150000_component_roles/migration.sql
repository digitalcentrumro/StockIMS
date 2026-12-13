ALTER TABLE "inventory_components" ADD COLUMN "role" TEXT;

UPDATE "inventory_components"
SET "role" = CASE
  WHEN lower("componentType" || ' ' || "name") ~ '(motherboard|mainboard| board |\mb[0-9]{3}\M|\mz[0-9]{3}\M|\mx[0-9]{3}\M)' THEN 'MOTHERBOARD'
  WHEN lower("componentType" || ' ' || "name") ~ '(processor|\mcpu\M|core i[3579]|ryzen|xeon)' THEN 'CPU'
  WHEN lower("componentType" || ' ' || "name") ~ '(memory|\mram\M|ddr[345]|dimm)' THEN 'RAM'
  WHEN lower("componentType" || ' ' || "name") ~ '(storage|\mssd\M|nvme|hard drive|\mhdd\M)' THEN 'STORAGE'
  WHEN lower("componentType" || ' ' || "name") ~ '(graphics|\mgpu\M|geforce|radeon|quadro|arc graphics)' THEN 'GPU'
  WHEN lower("componentType" || ' ' || "name") ~ '(power supply|\mpsu\M|supernova|toughpower|straight power|focus gx|rm[0-9]{3})' THEN 'PSU'
  WHEN lower("componentType" || ' ' || "name") ~ '(cooler|cooling|heatsink|\maio\M|noctua|kraken|dark rock|liquid freezer)' THEN 'COOLER'
  WHEN lower("componentType" || ' ' || "name") ~ '(\mcase\M|chassis|tower enclosure)' THEN 'CASE'
  ELSE NULL
END;

CREATE INDEX "inventory_components_role_idx" ON "inventory_components"("role");
CREATE INDEX "inventory_components_installedEquipmentId_role_idx" ON "inventory_components"("installedEquipmentId", "role");
