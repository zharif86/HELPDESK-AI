# Database design

PostgreSQL database `helpdesk` in local development. Prisma schema: `prisma/schema.prisma`. Migrations:

- `20261125002623_phase1_foundation` — initial tables
- `20261125090000_phase1_integrity` — assigning-user foreign key, its index, and Department Head read grants
- `20261126040000_phase2_helpdesk_core` — tickets, categories, priority rules, sequences, assignments, comments, activities, attachments; optional `users.specialisation`
- `20261128070000_phase3a_knowledge_base` — knowledge categories, tags, articles, versions, reviews, feedback, attachments, article number sequences
- `20261128120000_phase3c_ai_rag_foundation` — AI configuration, document chunks, JSON embeddings, AI usage logs
- `20261128140000_phase3d_ai_assistant` — AI conversations, messages, response feedback
- `20261128160000_phase3e_ai_to_ticket` — AI ticket submission / idempotency records

Primary keys are CUID strings except composite keys on `role_permissions`, `user_roles`, and `knowledge_article_tags`; the string key on `system_settings`; and integer year on `ticket_number_sequences` / `knowledge_article_number_sequences`.

## Phase 1 tables

Unchanged in behaviour: `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `departments`, `locations`, `sessions`, `audit_logs`, `system_settings`. See earlier Phase 1 notes for constraints. Phase 2 added nullable `users.specialisation` only.

## Phase 2 tables

### ticket_number_sequences

Primary key `year`. `last_value` increments atomically for `INC-{year}-{######}`.

### ticket_categories

Unique `code`. Optional `parent_id` with `ON DELETE RESTRICT`. `is_active`, `sort_order`. Categories referenced by tickets are not deleted; deactivate instead.

### ticket_priority_rules

Unique `(impact, urgency)` → `priority`.

### tickets

Unique `number`. Status, impact, urgency, priority enums. Requester required (`ON DELETE RESTRICT`). Department/location/incident location use `ON DELETE SET NULL`. Category/subcategory use `ON DELETE RESTRICT`. Assignee `ON DELETE SET NULL`. Snapshot fields store requester department/location names at creation. Nullable AI readiness fields and `asset_id` (no FK) are reserved for later modules. `source` is `USER`, `ADMIN`, or `AI`.

### ticket_assignments

History of assignments. Cascade delete with ticket. Assignee restrict. Assigning officer set null if removed.

### ticket_comments

`PUBLIC` or `INTERNAL` visibility. Cascade with ticket. Author restrict.

### ticket_activities

Append-only timeline. Actor set null if removed. Cascade with ticket.

### ticket_attachments

Metadata only. `storage_key` unique. Files live on private disk. Internal flag hides employee downloads. Cascade with ticket.

## Phase 3A tables

### knowledge_article_number_sequences

Primary key `year`. Atomic `KB-{year}-{######}` allocation (same pattern as tickets).

### knowledge_categories

Unique `code`. Optional `parent_id` with `ON DELETE RESTRICT`. Seeded independently of ticket categories.

### knowledge_tags / knowledge_article_tags

Tags by unique `slug`. M2M to articles.

### knowledge_articles

Unique `number`. Status enum: DRAFT, IN_REVIEW, APPROVED, PUBLISHED, ARCHIVED. Locale: EN, MS, BOTH. Soft delete via `deleted_at`. Author required; reviewer optional. Category `ON DELETE RESTRICT`.

### knowledge_article_versions

Immutable snapshots per version number (`@@unique([articleId, version])`).

### knowledge_article_reviews

Append-only lifecycle actions (submit, approve, reject, publish, archive, restore) with from/to status.

### knowledge_article_feedback

One feedback row per user per article (`@@unique([articleId, userId])`). Published articles only at service layer.

### knowledge_article_attachments

Metadata for private files (`storage_key` unique). Upload UI deferred to Phase 3B.

## Phase 3C tables

### Vector storage decision

Local PostgreSQL 19 (embedded) exposes only `plpgsql`. **pgvector is not installed and not listed in `pg_available_extensions`.** Phase 3C therefore stores embedding vectors as **JSON float arrays** in `document_embeddings.vector` and computes cosine similarity in application code. Trade-off: simpler ops and no extension dependency; similarity search is O(n) over active embeddings (acceptable for early corpus sizes; revisit with pgvector or an external vector store if scale requires it).

### ai_configurations

Singleton row `id = default`. Non-secret runtime settings: enable flag, chat/embedding provider keys and models, dimensions, embedding version, per-user hourly limit, timeout, min retrieval score. Secrets remain in environment variables.

### document_chunks

Prepared published-article text segments (`article_id`, `article_number`, `article_title`, `section`, `content`, `content_hash`, `is_active`). Unique `(article_id, chunk_index)`.

### document_embeddings

One vector row per chunk for a given `(provider, model, embedding_version)`. `dimensions` stored for compatibility checks. Cascade delete with chunk.

### ai_usage_logs

Request metadata: actor, feature, provider, model, outcome, latency, optional token counts, `source_refs` (article numbers). No secret columns; metadata redacted on write.

## Phase 3D tables

### ai_conversations

Owner-scoped threads (`user_id`, `title`, `status` ACTIVE|ARCHIVED). Soft-delete via ARCHIVED. Indexed by `(user_id, updated_at)`.

### ai_conversation_messages

`USER` / `ASSISTANT` roles with `COMPLETE` | `FAILED` status. Optional `provider`, `model`, `request_id`, `source_refs` (JSON citation metadata), `error_code`. Cascade with conversation.

### ai_message_feedback

One feedback row per assistant message (`message_id` unique): `helpful`, optional `comment`, owning `user_id`.

### ai_ticket_submissions

Idempotent AI-to-ticket workflow rows: unique `idempotency_key`, status `DRAFT|SUBMITTING|SUBMITTED|FAILED`, optional unique `ticket_id` / `ticket_number`, `draft_payload` JSON, `troubleshooting_summary`. Ticket rows themselves remain in `tickets` and are created only via the Ticket Service.

## Integrity choices

- Phase 1 and Phase 2 migrations are never rewritten.
- Audit, ticket activity, and knowledge review immutability are application-level.
- Asset and SLA tables remain out of scope.
