-- The preceding PSU correction intentionally recognizes wattage-only PSU
-- specifications, but GPU specifications also contain board-power wattage.
-- Restore explicit graphics products after that broad correction while leaving
-- manually classified non-graphics components untouched.
UPDATE "inventory_components"
SET "role" = 'GPU'
WHERE "role" = 'PSU'
  AND lower("componentType" || ' ' || "name" || ' ' || COALESCE("specs", ''))
    ~ '(graphics|\mgpu\M|geforce|radeon|quadro|arc graphics)';
