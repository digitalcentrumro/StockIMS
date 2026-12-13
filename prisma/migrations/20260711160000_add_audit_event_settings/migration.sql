CREATE TABLE "audit_event_settings" (
  "id" TEXT NOT NULL,
  "eventKey" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "audit_event_settings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "audit_event_settings_eventKey_key" ON "audit_event_settings"("eventKey");
