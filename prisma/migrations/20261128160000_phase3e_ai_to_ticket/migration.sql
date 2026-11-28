-- Phase 3E: idempotent AI-to-ticket submission records (tickets still created via Ticket Service).

CREATE TYPE "AiTicketSubmissionStatus" AS ENUM ('DRAFT', 'SUBMITTING', 'SUBMITTED', 'FAILED');

CREATE TABLE "ai_ticket_submissions" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "status" "AiTicketSubmissionStatus" NOT NULL DEFAULT 'DRAFT',
    "ticket_id" TEXT,
    "ticket_number" TEXT,
    "draft_payload" JSONB NOT NULL,
    "troubleshooting_summary" TEXT NOT NULL,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "submitted_at" TIMESTAMP(3),

    CONSTRAINT "ai_ticket_submissions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ai_ticket_submissions_idempotency_key_key" ON "ai_ticket_submissions"("idempotency_key");
CREATE UNIQUE INDEX "ai_ticket_submissions_ticket_id_key" ON "ai_ticket_submissions"("ticket_id");
CREATE INDEX "ai_ticket_submissions_conversation_id_status_idx" ON "ai_ticket_submissions"("conversation_id", "status");
CREATE INDEX "ai_ticket_submissions_user_id_created_at_idx" ON "ai_ticket_submissions"("user_id", "created_at");

ALTER TABLE "ai_ticket_submissions" ADD CONSTRAINT "ai_ticket_submissions_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_ticket_submissions" ADD CONSTRAINT "ai_ticket_submissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
