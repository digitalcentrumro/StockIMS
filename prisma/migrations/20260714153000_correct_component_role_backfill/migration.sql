UPDATE "inventory_components"
SET "role" = 'PSU'
WHERE lower("name" || ' ' || COALESCE("specs", '')) ~ '(power supply|\mpsu\M|supernova|toughpower|straight power|focus gx|rm[0-9]{3}|sf750|[0-9]{3,4}[[:space:]]*w\M|80 plus|fully modular)';

UPDATE "inventory_components"
SET "role" = NULL
WHERE lower("name") ~ '(\mfan\M|nf-a[0-9])';
