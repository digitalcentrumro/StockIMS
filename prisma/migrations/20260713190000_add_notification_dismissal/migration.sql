ALTER TABLE "notifications"
ADD COLUMN "isDismissed" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "notifications_isDismissed_idx" ON "notifications"("isDismissed");
