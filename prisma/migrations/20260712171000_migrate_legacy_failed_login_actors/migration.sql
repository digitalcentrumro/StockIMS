-- Older releases could represent failed authentication as LOGIN with success=false.
UPDATE "audit_logs"
SET "actorType" = 'SYSTEM',
    "userId" = NULL
WHERE "action" = 'LOGIN'
  AND "details" LIKE '%"success":false%';
