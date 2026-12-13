CREATE TABLE "equipment_invoice_storage_deletions" (
    "id" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "deleteAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equipment_invoice_storage_deletions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "equipment_invoice_storage_deletions_objectKey_key"
    ON "equipment_invoice_storage_deletions"("objectKey");

CREATE INDEX "equipment_invoice_storage_deletions_deleteAfter_createdAt_idx"
    ON "equipment_invoice_storage_deletions"("deleteAfter", "createdAt");
