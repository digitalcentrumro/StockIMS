-- Audit events can originate from an authenticated user or from StockIMS itself.
ALTER TABLE "audit_logs"
ADD COLUMN "actorType" TEXT NOT NULL DEFAULT 'USER';

ALTER TABLE "audit_logs"
ALTER COLUMN "userId" DROP NOT NULL;

-- Historical failed-login events were attached to the first Owner only because
-- the previous schema required a user. They are unauthenticated system events.
UPDATE "audit_logs"
SET "actorType" = 'SYSTEM',
    "userId" = NULL
WHERE "action" = 'LOGIN_FAILED';

ALTER TABLE "audit_logs"
ADD CONSTRAINT "audit_logs_actor_type_check"
CHECK (
  ("actorType" = 'USER' AND "userId" IS NOT NULL)
  OR ("actorType" = 'SYSTEM' AND "userId" IS NULL)
);

CREATE INDEX "audit_logs_actorType_idx" ON "audit_logs"("actorType");
