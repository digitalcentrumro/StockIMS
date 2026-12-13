-- Persist Stocky conversations per authenticated user so chat history survives
-- page refreshes and sign-out/sign-in cycles.
CREATE TABLE "stocky_conversations" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationState" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stocky_conversations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stocky_messages" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "references" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stocky_messages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "stocky_conversations_userId_key" ON "stocky_conversations"("userId");
CREATE INDEX "stocky_messages_conversationId_createdAt_idx" ON "stocky_messages"("conversationId", "createdAt");

ALTER TABLE "stocky_conversations"
ADD CONSTRAINT "stocky_conversations_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "stocky_messages"
ADD CONSTRAINT "stocky_messages_conversationId_fkey"
FOREIGN KEY ("conversationId") REFERENCES "stocky_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
