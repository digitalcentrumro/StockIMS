CREATE TABLE "realtime_events" (
    "sequence" BIGSERIAL NOT NULL,
    "scopes" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "realtime_events_pkey" PRIMARY KEY ("sequence")
);

CREATE INDEX "realtime_events_occurredAt_idx" ON "realtime_events"("occurredAt");
