-- Phase 3E remediation: unique AI submission key on tickets for recovery after
-- ticket create succeeds but submission finalisation fails / process crashes.

ALTER TABLE "tickets" ADD COLUMN "ai_idempotency_key" TEXT;

CREATE UNIQUE INDEX "tickets_ai_idempotency_key_key" ON "tickets"("ai_idempotency_key");
