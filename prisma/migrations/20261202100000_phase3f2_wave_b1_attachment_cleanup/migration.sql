-- Phase 3F.2 Wave B.1: durable attachment cleanup queue (additive).

CREATE TYPE "AttachmentCleanupStatus" AS ENUM ('PENDING', 'DONE', 'FAILED');

CREATE TABLE "attachment_cleanup_jobs" (
    "id" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "parent_type" TEXT NOT NULL,
    "parent_id" TEXT,
    "status" "AttachmentCleanupStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "attachment_cleanup_jobs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "attachment_cleanup_jobs_status_created_at_idx" ON "attachment_cleanup_jobs"("status", "created_at");
CREATE INDEX "attachment_cleanup_jobs_storage_key_idx" ON "attachment_cleanup_jobs"("storage_key");
