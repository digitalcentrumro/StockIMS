ALTER TABLE "stocky_conversations" ADD COLUMN "scopeKey" TEXT;

UPDATE "stocky_conversations"
SET "scopeKey" = 'user:' || "userId"
WHERE "scopeKey" IS NULL;

ALTER TABLE "stocky_conversations" ALTER COLUMN "scopeKey" SET NOT NULL;

DROP INDEX IF EXISTS "stocky_conversations_userId_key";
CREATE UNIQUE INDEX "stocky_conversations_scopeKey_key" ON "stocky_conversations"("scopeKey");
CREATE INDEX "stocky_conversations_userId_idx" ON "stocky_conversations"("userId");
