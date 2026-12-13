-- Add a permanent, cross-inventory asset-tag registry and stable code allocation.
CREATE TABLE "asset_tag_registry" (
    "id" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "normalizedTag" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "typeCode" INTEGER,
    "categoryCode" INTEGER,
    "sequence" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_tag_registry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "asset_tag_codes" (
    "id" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "dimension" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "code" INTEGER NOT NULL,
    "label" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_tag_codes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "asset_tag_counters" (
    "scope" TEXT NOT NULL,
    "nextValue" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_tag_counters_pkey" PRIMARY KEY ("scope")
);

CREATE UNIQUE INDEX "asset_tag_registry_normalizedTag_key" ON "asset_tag_registry"("normalizedTag");
CREATE INDEX "asset_tag_registry_entity_entityId_idx" ON "asset_tag_registry"("entity", "entityId");
CREATE INDEX "asset_tag_registry_status_idx" ON "asset_tag_registry"("status");
CREATE UNIQUE INDEX "asset_tag_codes_entity_dimension_sourceKey_key" ON "asset_tag_codes"("entity", "dimension", "sourceKey");
CREATE UNIQUE INDEX "asset_tag_codes_entity_dimension_code_key" ON "asset_tag_codes"("entity", "dimension", "code");
CREATE INDEX "asset_tag_codes_entity_dimension_idx" ON "asset_tag_codes"("entity", "dimension");

ALTER TABLE "networking_equipment" ADD COLUMN "assetTag" TEXT;
CREATE UNIQUE INDEX "networking_equipment_assetTag_key" ON "networking_equipment"("assetTag");
CREATE INDEX "networking_equipment_assetTag_idx" ON "networking_equipment"("assetTag");

-- Networking previously had no asset tags. Give existing device types stable codes,
-- use the permanent default category code, and backfill devices deterministically.
DO $$
BEGIN
    IF (SELECT count(*) FROM "networking_equipment_types") > 99 THEN
        RAISE EXCEPTION 'Cannot allocate networking asset tags: more than 99 networking types exist.';
    END IF;
END $$;

INSERT INTO "asset_tag_codes" ("id", "entity", "dimension", "sourceKey", "code", "label")
SELECT
    'atc_' || md5('NETWORKING:TYPE:' || ranked."id"),
    'NETWORKING',
    'TYPE',
    ranked."id",
    ranked."code",
    ranked."name"
FROM (
    SELECT "id", "name", row_number() OVER (ORDER BY "createdAt", "id")::integer AS "code"
    FROM "networking_equipment_types"
) ranked;

INSERT INTO "asset_tag_codes" ("id", "entity", "dimension", "sourceKey", "code", "label")
VALUES ('atc_' || md5('NETWORKING:CATEGORY:default'), 'NETWORKING', 'CATEGORY', 'default', 1, 'Networking');

WITH occupied_tags AS (
    SELECT upper(btrim("assetTag")) AS tag FROM "equipment" WHERE "assetTag" IS NOT NULL
    UNION ALL
    SELECT upper(btrim("assetTag")) FROM "inventory_accessories" WHERE "assetTag" IS NOT NULL
    UNION ALL
    SELECT upper(btrim("assetTag")) FROM "inventory_consumables" WHERE "assetTag" IS NOT NULL
    UNION ALL
    SELECT upper(btrim("assetTag")) FROM "inventory_components" WHERE "assetTag" IS NOT NULL
), occupied_sequences AS (
    SELECT
        split_part(tag, '-', 2)::integer AS "typeCode",
        max(split_part(tag, '-', 4)::integer) AS "maximumSequence"
    FROM occupied_tags
    WHERE tag ~ '^NET-[0-9]{2}-01-[0-9]{2,6}$'
    GROUP BY split_part(tag, '-', 2)::integer
), numbered AS (
    SELECT
        equipment."id",
        type_codes."code" AS "typeCode",
        coalesce(occupied_sequences."maximumSequence", 0) + (row_number() OVER (
            PARTITION BY equipment."typeId"
            ORDER BY equipment."createdAt", equipment."id"
        ))::integer AS "sequence"
    FROM "networking_equipment" equipment
    JOIN "asset_tag_codes" type_codes
      ON type_codes."entity" = 'NETWORKING'
     AND type_codes."dimension" = 'TYPE'
     AND type_codes."sourceKey" = equipment."typeId"
    LEFT JOIN occupied_sequences ON occupied_sequences."typeCode" = type_codes."code"
)
UPDATE "networking_equipment" equipment
SET "assetTag" = 'NET-' || lpad(numbered."typeCode"::text, 2, '0') || '-01-' || lpad(numbered."sequence"::text, 2, '0')
FROM numbered
WHERE equipment."id" = numbered."id";

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "networking_equipment"
        WHERE split_part("assetTag", '-', 4)::integer > 999999
    ) THEN
        RAISE EXCEPTION 'Cannot allocate networking asset tags: a sequence would exceed 999999.';
    END IF;
END $$;

-- Reserve every pre-existing tag without rewriting it. Grouping by normalized value
-- safely handles legacy cross-table duplicates while preventing any future reuse.
WITH existing_tags AS (
    SELECT "assetTag" AS tag FROM "equipment" WHERE "assetTag" IS NOT NULL AND btrim("assetTag") <> ''
    UNION ALL
    SELECT "assetTag" FROM "inventory_accessories" WHERE "assetTag" IS NOT NULL AND btrim("assetTag") <> ''
    UNION ALL
    SELECT "assetTag" FROM "inventory_consumables" WHERE "assetTag" IS NOT NULL AND btrim("assetTag") <> ''
    UNION ALL
    SELECT "assetTag" FROM "inventory_components" WHERE "assetTag" IS NOT NULL AND btrim("assetTag") <> ''
    UNION ALL
    SELECT "assetTag" FROM "networking_equipment" WHERE "assetTag" IS NOT NULL AND btrim("assetTag") <> ''
), distinct_tags AS (
    SELECT min(btrim(tag)) AS tag, upper(btrim(tag)) AS normalized
    FROM existing_tags
    GROUP BY upper(btrim(tag))
)
INSERT INTO "asset_tag_registry" ("id", "tag", "normalizedTag", "entity", "status")
SELECT 'atr_' || md5(normalized), tag, normalized, 'LEGACY', 'LEGACY'
FROM distinct_tags;

-- Continue sequence allocation above the networking values assigned during backfill.
INSERT INTO "asset_tag_counters" ("scope", "nextValue")
SELECT
    'sequence:NETWORKING:' || type_codes."code" || ':1',
    coalesce(max(split_part(equipment."assetTag", '-', 4)::integer), 0) + 1
FROM "asset_tag_codes" type_codes
LEFT JOIN "networking_equipment" equipment
  ON equipment."typeId" = type_codes."sourceKey"
WHERE type_codes."entity" = 'NETWORKING' AND type_codes."dimension" = 'TYPE'
GROUP BY type_codes."code";

INSERT INTO "asset_tag_counters" ("scope", "nextValue")
VALUES
    ('code:NETWORKING:TYPE', (SELECT coalesce(max("code"), 0) + 1 FROM "asset_tag_codes" WHERE "entity" = 'NETWORKING' AND "dimension" = 'TYPE')),
    ('code:NETWORKING:CATEGORY', 2);
