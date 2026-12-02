-- Phase 3F.2 Wave B: retrieval index status + durable rate-limit buckets (additive).

CREATE TYPE "KnowledgeRetrievalIndexStatus" AS ENUM ('NONE', 'PENDING', 'INDEXED', 'FAILED', 'REMOVED');

ALTER TABLE "knowledge_articles"
  ADD COLUMN "retrieval_index_status" "KnowledgeRetrievalIndexStatus" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "retrieval_indexed_at" TIMESTAMP(3),
  ADD COLUMN "retrieval_index_error" TEXT;

CREATE TABLE "rate_limit_buckets" (
  "key" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  "reset_at" TIMESTAMP(3) NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "rate_limit_buckets_reset_at_idx" ON "rate_limit_buckets"("reset_at");
