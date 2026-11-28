-- Phase 3A Knowledge Base foundation. Does not alter Phase 1 or Phase 2 tables.

CREATE TYPE "KnowledgeArticleStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'ARCHIVED');
CREATE TYPE "KnowledgeArticleLocale" AS ENUM ('EN', 'MS', 'BOTH');

CREATE TABLE "knowledge_article_number_sequences" (
    "year" INTEGER NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "knowledge_article_number_sequences_pkey" PRIMARY KEY ("year")
);

CREATE TABLE "knowledge_categories" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "parent_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,
    CONSTRAINT "knowledge_categories_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "knowledge_tags" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "knowledge_tags_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "knowledge_articles" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "problem_description" TEXT NOT NULL,
    "symptoms" TEXT,
    "possible_causes" TEXT,
    "prerequisites" TEXT,
    "solution_steps" TEXT NOT NULL,
    "warnings" TEXT,
    "escalation_conditions" TEXT,
    "keywords" TEXT,
    "locale" "KnowledgeArticleLocale" NOT NULL DEFAULT 'BOTH',
    "status" "KnowledgeArticleStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "category_id" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "reviewer_id" TEXT,
    "published_at" TIMESTAMP(3),
    "archived_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_by_id" TEXT,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "knowledge_articles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "knowledge_article_tags" (
    "article_id" TEXT NOT NULL,
    "tag_id" TEXT NOT NULL,
    CONSTRAINT "knowledge_article_tags_pkey" PRIMARY KEY ("article_id","tag_id")
);

CREATE TABLE "knowledge_article_versions" (
    "id" TEXT NOT NULL,
    "article_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "problem_description" TEXT NOT NULL,
    "symptoms" TEXT,
    "possible_causes" TEXT,
    "prerequisites" TEXT,
    "solution_steps" TEXT NOT NULL,
    "warnings" TEXT,
    "escalation_conditions" TEXT,
    "keywords" TEXT,
    "locale" "KnowledgeArticleLocale" NOT NULL,
    "status" "KnowledgeArticleStatus" NOT NULL,
    "category_id" TEXT NOT NULL,
    "change_summary" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "knowledge_article_versions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "knowledge_article_reviews" (
    "id" TEXT NOT NULL,
    "article_id" TEXT NOT NULL,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "from_status" "KnowledgeArticleStatus" NOT NULL,
    "to_status" "KnowledgeArticleStatus" NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "knowledge_article_reviews_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "knowledge_article_feedback" (
    "id" TEXT NOT NULL,
    "article_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "helpful" BOOLEAN NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "knowledge_article_feedback_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "knowledge_article_attachments" (
    "id" TEXT NOT NULL,
    "article_id" TEXT NOT NULL,
    "uploaded_by_id" TEXT NOT NULL,
    "original_name" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "knowledge_article_attachments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "knowledge_categories_code_key" ON "knowledge_categories"("code");
CREATE INDEX "knowledge_categories_parent_id_idx" ON "knowledge_categories"("parent_id");
CREATE INDEX "knowledge_categories_is_active_idx" ON "knowledge_categories"("is_active");
CREATE INDEX "knowledge_categories_sort_order_idx" ON "knowledge_categories"("sort_order");

CREATE UNIQUE INDEX "knowledge_tags_slug_key" ON "knowledge_tags"("slug");
CREATE INDEX "knowledge_tags_name_idx" ON "knowledge_tags"("name");

CREATE UNIQUE INDEX "knowledge_articles_number_key" ON "knowledge_articles"("number");
CREATE INDEX "knowledge_articles_status_idx" ON "knowledge_articles"("status");
CREATE INDEX "knowledge_articles_category_id_idx" ON "knowledge_articles"("category_id");
CREATE INDEX "knowledge_articles_author_id_idx" ON "knowledge_articles"("author_id");
CREATE INDEX "knowledge_articles_reviewer_id_idx" ON "knowledge_articles"("reviewer_id");
CREATE INDEX "knowledge_articles_locale_idx" ON "knowledge_articles"("locale");
CREATE INDEX "knowledge_articles_published_at_idx" ON "knowledge_articles"("published_at");
CREATE INDEX "knowledge_articles_deleted_at_idx" ON "knowledge_articles"("deleted_at");
CREATE INDEX "knowledge_articles_created_at_idx" ON "knowledge_articles"("created_at");

CREATE INDEX "knowledge_article_tags_tag_id_idx" ON "knowledge_article_tags"("tag_id");

CREATE UNIQUE INDEX "knowledge_article_versions_article_id_version_key" ON "knowledge_article_versions"("article_id", "version");
CREATE INDEX "knowledge_article_versions_article_id_idx" ON "knowledge_article_versions"("article_id");
CREATE INDEX "knowledge_article_versions_created_at_idx" ON "knowledge_article_versions"("created_at");

CREATE INDEX "knowledge_article_reviews_article_id_idx" ON "knowledge_article_reviews"("article_id");
CREATE INDEX "knowledge_article_reviews_actor_id_idx" ON "knowledge_article_reviews"("actor_id");
CREATE INDEX "knowledge_article_reviews_action_idx" ON "knowledge_article_reviews"("action");
CREATE INDEX "knowledge_article_reviews_created_at_idx" ON "knowledge_article_reviews"("created_at");

CREATE UNIQUE INDEX "knowledge_article_feedback_article_id_user_id_key" ON "knowledge_article_feedback"("article_id", "user_id");
CREATE INDEX "knowledge_article_feedback_article_id_idx" ON "knowledge_article_feedback"("article_id");
CREATE INDEX "knowledge_article_feedback_user_id_idx" ON "knowledge_article_feedback"("user_id");
CREATE INDEX "knowledge_article_feedback_helpful_idx" ON "knowledge_article_feedback"("helpful");

CREATE UNIQUE INDEX "knowledge_article_attachments_storage_key_key" ON "knowledge_article_attachments"("storage_key");
CREATE INDEX "knowledge_article_attachments_article_id_idx" ON "knowledge_article_attachments"("article_id");
CREATE INDEX "knowledge_article_attachments_uploaded_by_id_idx" ON "knowledge_article_attachments"("uploaded_by_id");

ALTER TABLE "knowledge_categories" ADD CONSTRAINT "knowledge_categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "knowledge_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "knowledge_categories" ADD CONSTRAINT "knowledge_categories_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "knowledge_articles" ADD CONSTRAINT "knowledge_articles_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "knowledge_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "knowledge_articles" ADD CONSTRAINT "knowledge_articles_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "knowledge_articles" ADD CONSTRAINT "knowledge_articles_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "knowledge_articles" ADD CONSTRAINT "knowledge_articles_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "knowledge_articles" ADD CONSTRAINT "knowledge_articles_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "knowledge_article_tags" ADD CONSTRAINT "knowledge_article_tags_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "knowledge_articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "knowledge_article_tags" ADD CONSTRAINT "knowledge_article_tags_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "knowledge_tags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "knowledge_article_versions" ADD CONSTRAINT "knowledge_article_versions_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "knowledge_articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "knowledge_article_versions" ADD CONSTRAINT "knowledge_article_versions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "knowledge_article_reviews" ADD CONSTRAINT "knowledge_article_reviews_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "knowledge_articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "knowledge_article_reviews" ADD CONSTRAINT "knowledge_article_reviews_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "knowledge_article_feedback" ADD CONSTRAINT "knowledge_article_feedback_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "knowledge_articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "knowledge_article_feedback" ADD CONSTRAINT "knowledge_article_feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "knowledge_article_attachments" ADD CONSTRAINT "knowledge_article_attachments_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "knowledge_articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "knowledge_article_attachments" ADD CONSTRAINT "knowledge_article_attachments_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
