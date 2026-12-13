ALTER TABLE "inventory_accessories" ADD COLUMN "unitCost" DECIMAL(12,2), ADD COLUMN "currency" TEXT;
ALTER TABLE "inventory_consumables" ADD COLUMN "unitCost" DECIMAL(12,2), ADD COLUMN "currency" TEXT;
ALTER TABLE "inventory_components" ADD COLUMN "unitCost" DECIMAL(12,2), ADD COLUMN "currency" TEXT;
ALTER TABLE "licenses" ADD COLUMN "unitCost" DECIMAL(12,2), ADD COLUMN "currency" TEXT;
