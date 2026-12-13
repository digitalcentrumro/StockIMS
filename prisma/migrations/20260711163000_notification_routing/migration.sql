CREATE TABLE "notification_routing_settings" (
    "eventKey" TEXT NOT NULL,
    "inApp" BOOLEAN NOT NULL DEFAULT true,
    "email" BOOLEAN NOT NULL DEFAULT false,
    "slack" BOOLEAN NOT NULL DEFAULT false,
    "teams" BOOLEAN NOT NULL DEFAULT false,
    "settings" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "notification_routing_settings_pkey" PRIMARY KEY ("eventKey")
);

CREATE TABLE "notification_dispatch_logs" (
    "id" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_dispatch_logs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "notification_dispatch_logs_dedupeKey_channel_key" ON "notification_dispatch_logs"("dedupeKey", "channel");
CREATE INDEX "notification_dispatch_logs_eventKey_idx" ON "notification_dispatch_logs"("eventKey");
CREATE INDEX "notification_dispatch_logs_createdAt_idx" ON "notification_dispatch_logs"("createdAt");
