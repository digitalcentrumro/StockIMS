CREATE TABLE "demo_session_leases" (
    "schemaName" TEXT NOT NULL,
    "overlaySchema" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "demo_session_leases_pkey" PRIMARY KEY ("schemaName")
);

CREATE INDEX "demo_session_leases_expiresAt_idx" ON "demo_session_leases"("expiresAt");
