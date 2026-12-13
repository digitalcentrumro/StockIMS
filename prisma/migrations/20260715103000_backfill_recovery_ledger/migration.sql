-- Legacy imports used `employeeId`; interactive recoveries use
-- `fromEmployeeId`. Preserve both shapes in the structured reporting ledger.
INSERT INTO "equipment_recoveries" (
  "id", "equipmentId", "fromEmployeeId", "recoveryType", "toOfficeId",
  "toEmployeeId", "offboardingTicket", "recoveredById", "recoveryDate", "createdAt"
)
SELECT
  a."id", a."entityId", COALESCE(d.details->>'fromEmployeeId', d.details->>'employeeId'),
  COALESCE(d.details->>'recoveryType', 'office'),
  CASE WHEN EXISTS (SELECT 1 FROM "offices" o WHERE o."id" = d.details->>'toOfficeId') THEN NULLIF(d.details->>'toOfficeId', '') END,
  CASE WHEN EXISTS (SELECT 1 FROM "employees" destination WHERE destination."id" = d.details->>'toEmployeeId') THEN NULLIF(d.details->>'toEmployeeId', '') END,
  NULLIF(d.details->>'offboardingTicket', ''), a."userId", a."createdAt", a."createdAt"
FROM "audit_logs" a
CROSS JOIN LATERAL (SELECT a."details"::jsonb AS details) d
JOIN "equipment" e ON e."id" = a."entityId"
JOIN "employees" employee ON employee."id" = COALESCE(d.details->>'fromEmployeeId', d.details->>'employeeId')
WHERE a."action" = 'RECOVER'
  AND a."entity" = 'Equipment'
  AND a."entityId" IS NOT NULL
  AND a."details" IS NOT NULL
  AND a."details" ~ '^\s*\{'
ON CONFLICT ("id") DO NOTHING;
