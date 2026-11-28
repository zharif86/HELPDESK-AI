# Development roadmap

Updated: 26 Nov 2026 (Phase 3 plan revised per owner review). Detail: `PHASE3_IMPLEMENTATION_PLAN.md`. Architecture: `AI_ARCHITECTURE.md`. Security: `AI_SECURITY.md`.

## Version map

| Version | Phase | Git tag | Status |
| --- | --- | --- | --- |
| 0.1.0 | Phase 1 — Foundation | `v0.1.0` | Complete (on GitHub) |
| 0.2.0 | Phase 2 — Helpdesk core | `v0.2.0` | Complete (on GitHub) |
| 0.3.0 | Phase 3 — AI Assistant & Knowledge Base | — | **3A–3B complete**; 3C–3F not started |
| — | Phase 4+ — Assets, SLA, Reports | — | Not started |

## Phase 1 — Foundation — complete

Accounts, organisation, RBAC, sessions, audit, settings, Vitest, Docker Compose.

## Phase 2 — Helpdesk core — complete

Tickets, categories, priority, assignment, workflow, comments, attachments, dashboards, tests, docs.

- Plan: `PHASE2_IMPLEMENTATION_PLAN.md`
- Report: `PHASE2_COMPLETION_REPORT.md`

## Phase 3 — AI Assistant & Knowledge Base — planned (revised)

**Current gate:** Phase **3B complete** (see `PHASE3B_COMPLETION_REPORT.md`). Waiting for owner approval before **3C** (AI providers + RAG). Do not start 3C–3F without explicit authorisation.

### Objectives

1. Knowledge Base with draft → review → approve → publish → archive.
2. AI IT Assistant (BM & EN) for **all five roles** via `ai.use`.
3. RAG over **published** articles only, with source attribution and re-indexing on publish/change/archive.
4. Multi-provider architecture: OpenAI, Gemini, local/self-hosted; separate chat and embedding providers.
5. AI → Phase 2 ticket after user confirmation (reuse `createTicket`).
6. Usable app when AI is not configured; no fabricated answers; no silent cross-provider fallback.

### Access (revised)

| Area | SYSTEM_ADMIN | IT_MANAGER | TECHNICIAN | EMPLOYEE | DEPARTMENT_HEAD |
| --- | --- | --- | --- | --- | --- |
| KB manage (create/edit/approve/publish/archive/categories) | Yes | Yes | No | No | No |
| KB read published + feedback | Yes | Yes | Yes | Yes | Yes |
| `ai.use` | Yes | Yes | Yes | Yes | Yes |
| `ai.configure` | Yes | No | No | No | No |
| `ai.analytics` | Yes | Yes | No | No | No |

### Constraints

- Extend Phase 1–2; new migrations only; never reset DB; never rewrite prior migrations.
- Reuse ticket services; no duplicate ticketing.
- No pgvector on local Postgres 19 — portable embeddings + app-side similarity.

### Subphases

| ID | Scope | Status |
| --- | --- | --- |
| **3A** | KB foundation + corrected permission catalogue (knowledge + `ai.*` keys) | Complete |
| **3B** | KB UI (readers vs admin/manager manage) | Complete |
| **3C** | Providers, RAG, usage, config | Not started |
| **3D** | Assistant UI | Not started |
| **3E** | AI → ticket | Not started |
| **3F** | Security, tests, completion docs | Not started |

## Later phases — not started

IT Assets, SLA, Reports.

## How work proceeds

1. Revise plan/architecture docs when owner requires changes.
2. Wait for **explicit approval** before DB or source-code changes for the next subphase.
3. Implement, test (existing + new), typecheck, lint, validate Prisma.
4. Report completed vs outstanding; do not mark unfinished work complete.
5. Version/push when requested (`v0.3.0` after Phase 3 completion criteria).
