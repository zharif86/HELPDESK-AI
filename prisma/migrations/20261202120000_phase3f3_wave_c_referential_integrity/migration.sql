-- Phase 3F.3 Wave C: additive foreign keys (orphan counts verified as 0 before apply).
-- DocumentChunk.article_id -> knowledge_articles ON DELETE CASCADE (derived RAG index).
-- AiTicketSubmission.ticket_id -> tickets ON DELETE SET NULL (retain submission history).

ALTER TABLE "document_chunks"
ADD CONSTRAINT "document_chunks_article_id_fkey"
FOREIGN KEY ("article_id") REFERENCES "knowledge_articles"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_ticket_submissions"
ADD CONSTRAINT "ai_ticket_submissions_ticket_id_fkey"
FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
