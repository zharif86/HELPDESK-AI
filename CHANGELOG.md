# Changelog

## 0.3.0-phase3f.4-d0 — Phase 3F.4 Wave D.0 (operational readiness audit)

- Read-only operational readiness audit across D1–D6 (observability, cleanup jobs, KB index, rate limits, backup/DR, E2E).
- Report: `PHASE3F4_WAVE_D0_OPERATIONAL_READINESS_AUDIT.md`.
- No Wave D.1+ remediation in this tag; assessment only.

## 0.3.0-phase3f.3 — Phase 3F.3 Waves C–C.2 (security remediation + RBAC sync)

- AI egress PII minimisation, prompt-injection hardening, sanitised AI-to-ticket summaries.
- RBAC: `tickets.read_queue`, department scope fixes, additive permission sync tooling for development DB.
- Additive referential-integrity migration; dependency residual notes (`cross-spawn` patched; `effect` deferred with Prisma 7).
- Reports: Wave C completion, C.1 residual risk, C.2 RBAC sync.

## 0.3.0-phase3f.2-b1 — Phase 3F.2 Waves A–B.1 (security hardening)

- Auth/session, attachment MIME, CSP Report-Only, durable login rate limits, attachment cleanup queue.
- KB retrieval index status lifecycle; orphan report (dry-run).
- Completion and residual hardening reports for Waves A–B.1.

## 0.3.0-phase3e — Phase 3E (AI-to-Ticket)

- User-confirmed ticket draft from AI conversations with editable fields and explicit submit.
- Submissions go through the existing Ticket Service (`source: AI`, `aiSessionRef`, diagnostic summary).
- Idempotent `ai_ticket_submissions` records prevent duplicate creates on retry/double-submit.
- Audit events for draft, confirmation, success, failure, and duplicate rejection.
- No external AI provider activation; Phase 3F not started.

## 0.3.0-phase3d — Phase 3D (AI Assistant UI)

- AI IT Assistant at `/ai-assistant` with conversation sidebar, suggested ICT prompts, and guided troubleshooting.
- Own-conversation create/list/open/rename/delete with server-side ownership checks.
- Message send flow reuses Phase 3C orchestration, RAG, rate limits, and usage logging (mock provider).
- Knowledge Base source attribution with article links; helpful / not helpful feedback.
- Additive migration for conversations, messages, and feedback. AI remains disabled by default; no AI-to-Ticket (3E).

## 0.3.0-phase3c — Phase 3C (AI provider + RAG foundation)

- Provider-independent chat and embedding interfaces (OpenAI, Gemini, local OpenAI-compatible, mock, disabled).
- Server-side AI configuration (`ai.configure`), usage analytics (`ai.analytics`), runtime status (`ai.use`).
- Published-only RAG indexing with JSON vector storage (no pgvector), chunking, cosine retrieval, source attribution.
- Reindex on publish; remove index on archive/restore. Attachments excluded from RAG v1; PII minimised.
- Application rate limiting via `ai_usage_logs`. External provider HTTP blocked unless `AI_ALLOW_EXTERNAL_PROVIDERS=true`.
- AI disabled by default; no chat UI (Phase 3D). No real outbound provider calls in this phase.

## 0.3.0-phase3b.1 — Phase 3B.1 (KB security hardening)

- Privileged retrieval-index caller (`knowledge.read` or system job secret).
- Knowledge attachments mutable only in `DRAFT`; publish audits attachment set.
- Windows-safe attachment path containment; RFC 5987 download filenames.
- Author email redacted for published-only readers.
- Read-only role-permission drift inspection + reconciliation proposal (no auto-revoke).
- Phase 3C AI data-protection design note only; no outbound AI.

## 0.3.0-phase3b — Phase 3B (Knowledge Base UI)

- Knowledge Base dashboard, article list/search, detail reader, create/edit forms.
- Category and tag management screens for administrators and IT managers.
- Workflow actions in the UI: submit, approve, reject, publish, archive, restore.
- Version history, review history, and published-article feedback.
- Secure knowledge attachment upload/download via private storage and authorised API route.
- Navigation group for Knowledge; no AI provider work in this increment.

## 0.3.0-phase3a — Phase 3A (Knowledge Base foundation)

- Knowledge Base schema and migration `20261128070000_phase3a_knowledge_base`.
- Article lifecycle: Draft → Review → Approved → Published → Archived (with reject/restore).
- Categories, tags, versions, review history, published feedback, attachment metadata table.
- Concurrency-safe article numbers `KB-YYYY-######`.
- RBAC: only SYSTEM_ADMIN and IT_MANAGER manage content; readers get published search + feedback; `ai.*` permissions catalogued for later phases.
- Published-only retrieval helpers for future RAG (`searchPublishedKnowledge`, `listArticlesForRetrievalIndex`).
- No Knowledge Base UI and no AI provider integration in this increment.

## 0.2.0 — Phase 2

- Helpdesk tickets with concurrency-safe numbers `INC-YYYY-######`.
- Configurable categories, impact/urgency priority matrix, and status workflow.
- Assignment history, public comments, internal notes, activity timeline.
- Secure private attachments with authorised downloads.
- Role-scoped ticket lists, technician workspace, unassigned queue, and dashboard statistics from live data.
- Ticket permissions integrated into the existing RBAC catalogue.
- Migration `20261126040000_phase2_helpdesk_core` without rewriting Phase 1 migrations.

## 0.1.0 — Phase 1

- Sign-in, sessions, lockout, password change, and administrator password reset.
- User, department, location, role, audit, and settings screens backed by PostgreSQL.
- Server-side permission checks, department-head scoping, and last-administrator protection.
- Vitest coverage for authentication, authorisation, administration, and business rules.
