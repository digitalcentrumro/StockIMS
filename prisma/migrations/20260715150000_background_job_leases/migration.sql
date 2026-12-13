CREATE TABLE "background_job_leases" (
    "jobKey" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "leaseUntil" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "background_job_leases_pkey" PRIMARY KEY ("jobKey")
);

CREATE INDEX "background_job_leases_leaseUntil_idx" ON "background_job_leases"("leaseUntil");
