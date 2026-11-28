-- Phase 3C: AI configuration, RAG chunks/embeddings (JSON vectors), usage logs.
-- Decision: no pgvector — extension is not installed/available on local PostgreSQL 19.
-- Vectors are stored as JSON float arrays; similarity is computed in application code.

CREATE TABLE "ai_configurations" (
    "id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "chat_provider_key" TEXT NOT NULL DEFAULT 'disabled',
    "chat_model" TEXT NOT NULL DEFAULT '',
    "embedding_provider_key" TEXT NOT NULL DEFAULT 'disabled',
    "embedding_model" TEXT NOT NULL DEFAULT '',
    "embedding_dimensions" INTEGER NOT NULL DEFAULT 32,
    "embedding_version" TEXT NOT NULL DEFAULT 'v1',
    "max_requests_per_user_per_hour" INTEGER NOT NULL DEFAULT 60,
    "request_timeout_ms" INTEGER NOT NULL DEFAULT 30000,
    "min_retrieval_score" DOUBLE PRECISION NOT NULL DEFAULT 0.25,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,

    CONSTRAINT "ai_configurations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "document_chunks" (
    "id" TEXT NOT NULL,
    "article_id" TEXT NOT NULL,
    "article_number" TEXT NOT NULL,
    "article_title" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "chunk_index" INTEGER NOT NULL,
    "section" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_chunks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "document_embeddings" (
    "id" TEXT NOT NULL,
    "chunk_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "dimensions" INTEGER NOT NULL,
    "embedding_version" TEXT NOT NULL,
    "vector" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_embeddings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_usage_logs" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "actor_id" TEXT,
    "feature" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "error_code" TEXT,
    "latency_ms" INTEGER,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "source_refs" JSONB,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "document_chunks_article_id_idx" ON "document_chunks"("article_id");
CREATE INDEX "document_chunks_article_number_idx" ON "document_chunks"("article_number");
CREATE INDEX "document_chunks_is_active_idx" ON "document_chunks"("is_active");
CREATE UNIQUE INDEX "document_chunks_article_id_chunk_index_key" ON "document_chunks"("article_id", "chunk_index");

CREATE INDEX "document_embeddings_provider_model_embedding_version_idx" ON "document_embeddings"("provider", "model", "embedding_version");
CREATE INDEX "document_embeddings_dimensions_idx" ON "document_embeddings"("dimensions");
CREATE UNIQUE INDEX "document_embeddings_chunk_id_provider_model_embedding_version_key" ON "document_embeddings"("chunk_id", "provider", "model", "embedding_version");

CREATE INDEX "ai_usage_logs_actor_id_created_at_idx" ON "ai_usage_logs"("actor_id", "created_at");
CREATE INDEX "ai_usage_logs_feature_created_at_idx" ON "ai_usage_logs"("feature", "created_at");
CREATE INDEX "ai_usage_logs_provider_created_at_idx" ON "ai_usage_logs"("provider", "created_at");
CREATE INDEX "ai_usage_logs_outcome_idx" ON "ai_usage_logs"("outcome");
CREATE INDEX "ai_usage_logs_request_id_idx" ON "ai_usage_logs"("request_id");

ALTER TABLE "ai_configurations" ADD CONSTRAINT "ai_configurations_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "document_embeddings" ADD CONSTRAINT "document_embeddings_chunk_id_fkey" FOREIGN KEY ("chunk_id") REFERENCES "document_chunks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "ai_configurations" (
  "id",
  "enabled",
  "chat_provider_key",
  "chat_model",
  "embedding_provider_key",
  "embedding_model",
  "embedding_dimensions",
  "embedding_version",
  "max_requests_per_user_per_hour",
  "request_timeout_ms",
  "min_retrieval_score",
  "updated_at"
) VALUES (
  'default',
  false,
  'disabled',
  '',
  'disabled',
  '',
  32,
  'v1',
  60,
  30000,
  0.25,
  CURRENT_TIMESTAMP
);
