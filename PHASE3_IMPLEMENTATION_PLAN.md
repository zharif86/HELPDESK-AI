# Phase 3 implementation plan

Inspection date: 26 Nov 2026. Revised after project-owner review (same day). Phases 1–2 remain the base. **No database reset. No edits to existing migrations.**

Status: **Phase 3A implemented and verified.** Phase 3B–3F remain blocked pending owner approval. See `PHASE3A_COMPLETION_REPORT.md`.

Supporting architecture docs (must stay consistent with this plan):

- `AI_ARCHITECTURE.md`
- `AI_SECURITY.md`
- `DEVELOPMENT_ROADMAP.md`

## Findings from inspection

- Stack matches docs: Next.js 16.4.5 App Router, React 19, Prisma 7 (`src/generated/prisma`), PostgreSQL via `@prisma/adapter-pg`, Zod, Server Actions, Vitest.
- Schema today: Phase 1 organisation/auth + Phase 2 tickets. Knowledge / assets / SLA tables are not present.
- Tickets already reserve nullable AI fields and `TicketSource.AI`. Create path currently sets `ADMIN` or `USER` only — Phase 3E extends that without a second ticketing path.
- RBAC is catalogue-driven (`syncAccessCatalog`). Phase 3 extends `PERMISSIONS` / `ROLE_TEMPLATES`.
- Storage abstraction supports knowledge attachments under a private prefix.
- Local DB: PostgreSQL **19.0** embedded; **pgvector is not available**. Phase 3C uses portable JSON embeddings + application-side similarity.
- No AI provider packages or keys yet. App must remain usable when providers are unset (no fabricated answers).
- Existing migrations to keep untouched:
  - `20261125002623_phase1_foundation`
  - `20261125090000_phase1_integrity`
  - `20261126040000_phase2_helpdesk_core`

## Database rules (non-negotiable)

1. New migrations only (e.g. `…_phase3a_knowledge_base`, later `…_phase3c_ai_rag`).
2. Never edit or delete Phase 1 / Phase 2 migration SQL.
3. Never `prisma migrate reset`; never drop/truncate live Phase 1–2 data as part of deploy.
4. Tests may truncate **`helpdesk_test` only**, including new Phase 3 tables.
5. No API keys in `audit_logs`; extend `redact` for AI secret field names.
6. AI credentials in environment variables; non-secret config may live in `ai_configurations`.
7. Reuse existing Phase 2 ticket services; no duplicate ticketing workflow.

## Corrected role–permission matrix

All permissions are enforced in server services / actions, not only in the UI.

### Knowledge Base

| Key | Intent |
| --- | --- |
| `knowledge.read_published` | Search and read **published** articles |
| `knowledge.read` | Read all statuses (drafts, review, approved, published, archived) — managers/admins only |
| `knowledge.create` | Create articles |
| `knowledge.update` | Edit articles and manage versions |
| `knowledge.submit_review` | DRAFT → IN_REVIEW |
| `knowledge.approve` | Approve or reject (IN_REVIEW → APPROVED or back to DRAFT) |
| `knowledge.publish` | APPROVED → PUBLISHED; related unpublish flows as designed |
| `knowledge.archive` | Archive and restore (restore returns to DRAFT; never auto-publish) |
| `knowledge.categories.manage` | Manage categories and tags |
| `knowledge.feedback` | Submit helpful / not helpful on published articles |

| Role | Knowledge grants |
| --- | --- |
| **SYSTEM_ADMIN** | All knowledge keys (via `ALL_PERMISSIONS`) |
| **IT_MANAGER** | All knowledge keys listed above |
| **TECHNICIAN** | `knowledge.read_published`, `knowledge.feedback` only |
| **EMPLOYEE** | `knowledge.read_published`, `knowledge.feedback` |
| **DEPARTMENT_HEAD** | `knowledge.read_published`, `knowledge.feedback` |

**TECHNICIAN cannot** create, edit, submit for review, approve, reject, publish, archive, restore, or manage categories/tags/versions.

### AI Assistant

| Key | Roles |
| --- | --- |
| `ai.use` | SYSTEM_ADMIN, IT_MANAGER, TECHNICIAN, EMPLOYEE, DEPARTMENT_HEAD (all five) |
| `ai.configure` | SYSTEM_ADMIN only |
| `ai.analytics` | SYSTEM_ADMIN, IT_MANAGER |

Conversation ownership: users with `ai.use` access only their own conversations unless a later explicit admin-read permission is added.

Permission keys for AI are added to the catalogue in **3A** (alongside knowledge) so role sync is complete early; runtime AI behaviour lands in **3C–3D**.

## Subphases

| Subphase | Scope | Exit criteria |
| --- | --- | --- |
| **3A** | KB schema, migration, seed categories, **corrected** KB + AI permission catalogue, article/category/tag/version services | **Done** — see completion report |
| **3B** | KB UI: published search for all readers; manage UI for admin/manager only | Draft → review → publish works; technicians/employees cannot open manage mutations |
| **3C** | Multi-provider chat + embedding adapters, chunking, RAG, usage logs, config, unavailable mode | Published-only retrieval; no fake answers; embedding compatibility enforced |
| **3D** | Assistant UI for all roles with `ai.use` | Own-conversation isolation; BM/EN; sources; feedback |
| **3E** | AI → ticket draft → confirm → existing `createTicket` | Phase 2 rules + audit intact |
| **3F** | Security review, full tests, guides, completion report | Acceptance checklist; stop |

## Phase 3A — detailed plan (approval gate)

### Goals

Knowledge Base **data foundation** plus RBAC catalogue updates (knowledge + `ai.*` keys). No chat UI. No provider calls. No AI conversation tables in 3A.

### Enums

| Enum | Values |
| --- | --- |
| `KnowledgeArticleStatus` | `DRAFT`, `IN_REVIEW`, `APPROVED`, `PUBLISHED`, `ARCHIVED` |
| `KnowledgeArticleLocale` | `EN`, `MS`, `BOTH` |

Workflow:

```
DRAFT → IN_REVIEW → APPROVED → PUBLISHED → ARCHIVED
DRAFT → ARCHIVED (withdraw)
IN_REVIEW → DRAFT (reject)
APPROVED → DRAFT (rework)
PUBLISHED → ARCHIVED
ARCHIVED → DRAFT (restore; never auto-publish)
```

Only SYSTEM_ADMIN / IT_MANAGER (via `knowledge.approve` / `knowledge.publish` / `knowledge.archive`) perform review and publication transitions.

### Tables (3A)

| Table | Purpose |
| --- | --- |
| `knowledge_categories` | Stable `code`, tree optional, `is_active`, `sort_order` |
| `knowledge_tags` | Unique `slug` + name |
| `knowledge_articles` | Head revision + status + `KB-YYYY-######` |
| `knowledge_article_tags` | M2M |
| `knowledge_article_versions` | Immutable snapshots |
| `knowledge_article_attachments` | Metadata; private storage under `knowledge/` |
| `knowledge_article_feedback` | Helpful / not helpful |
| `knowledge_article_number_sequences` | Per-year counter |

Article content fields: title, category, problem description, symptoms, possible causes, prerequisites, solution steps, warnings, escalation conditions, keywords, locale, version, author, reviewer, published/archived timestamps, soft delete, audit user ids.

RAG (later) indexes only `status = PUBLISHED` and `deletedAt IS NULL`.

### Seed categories

Independent of ticket categories: HARDWARE, DESKTOP_LAPTOP, WINDOWS, NETWORK_LAN, WIFI, PRINTER, EMAIL, MICROSOFT_365, SOFTWARE, CYBERSECURITY, SERVER, ACCOUNT_ACCESS, OTHER_IT.

### Services (3A)

- `knowledge/numbering.ts`, `workflow.ts`, `category-seed.ts`
- KB category/tag/article services with server-side permission checks matching the matrix above
- Validators in `src/server/validators/knowledge.ts`
- Extend `syncAccessCatalog` / role templates

### Tests (3A)

- Categories seeded
- Employee / technician / department head **cannot** create or publish
- Admin / IT manager can create, approve, publish, archive, restore
- Published-list helper excludes draft / archived
- Concurrent article numbers unique
- Existing 31 Phase 1–2 tests remain green

### Out of 3A

Chat UI, AI tables, providers, embeddings, ticket escalation UI.

## Later subphases (binding design)

### 3B — KB UI

- Public/published routes for anyone with `knowledge.read_published`
- Manage/editor/category admin only for admin/manager permissions
- Attachments via existing storage patterns

### 3C — AI + RAG (see `AI_ARCHITECTURE.md`)

- Separate `AiChatProvider` and `EmbeddingProvider`
- Adapters: OpenAI, Google Gemini, local/self-hosted compatible endpoints
- Independently configurable chat vs embedding; model selection; availability; timeouts; rate limits; structured errors
- Embedding rows store provider, model, dimensions, embeddingVersion — **never** compare incompatible spaces
- No automatic cross-provider fallback without explicit admin configuration and approval
- `ai.configure` = SYSTEM_ADMIN; secrets in env only
- Publish → chunk → embed; update/archive → re-index or drop; retrieve published only; source attribution; BM/EN
- Prompt injection: retrieved text is untrusted data (`AI_SECURITY.md`)

### 3D — Assistant UI

`/assistant` for all five roles with `ai.use`; history; new/clear; copy; feedback; sources; escalation CTA.

### 3E — AI → ticket

Draft from conversation → user confirm → existing `createTicket` (`source: AI`, session linkage). No second ticketing system.

### 3F — Hardening

Full suite, docs refresh, `PHASE3_COMPLETION_REPORT.md`. Tag `v0.3.0` only after completion and when push is requested.

## RAG governance summary

| Article status | In published search | In RAG index |
| --- | --- | --- |
| DRAFT | No | No |
| IN_REVIEW | No | No |
| APPROVED (not published) | No | No |
| PUBLISHED | Yes | Yes |
| ARCHIVED | No | No |

Relationship: **publish** triggers indexing; **content change while published** re-indexes; **archive/unpublish/delete** removes or deactivates chunks.

## Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| No pgvector | JSON vectors + app-side similarity; optional later upgrade |
| Provider absent | Unavailable mode; KB/tickets still work |
| Draft leak into RAG | Status filter at index and query |
| Prompt injection | System rules precedence; untrusted context packing |
| Cross-provider data leak | No silent fallback; admin-explicit config only |
| Technician over-privileged on KB | Matrix above; tests deny write paths |
| Ticket regression | Reuse `createTicket` only |

## Execution note

Phase 3A is complete. **STOP** — do not start Phase 3B until the project owner explicitly approves.
