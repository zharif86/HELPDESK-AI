# Architecture

This document describes the application as it exists after Phase 3B (Knowledge Base UI). Phase 3C+ AI runtime is not implemented yet.

## Stack

- Next.js 16.4.5 App Router, React 19, TypeScript
- Tailwind CSS 4
- Prisma 7 with the `prisma-client` generator, output at `src/generated/prisma`
- PostgreSQL through `@prisma/adapter-pg`
- Zod for input validation
- bcryptjs (cost 12) for passwords
- Vitest for automated tests

The database URL is read from `prisma.config.ts`, not from the Prisma schema. `server-only` marks server modules so they are not imported by client components.

## Request path

Browser forms post to Server Actions in `src/server/actions`. Each action loads the current session, checks a permission, calls a service, and redirects or returns an error state. Pages in `src/app/(app)` do the same permission check before reading data. Attachment downloads use an authenticated route handler under `/api/tickets/attachments/[id]`.

```
Browser form
  -> Server Action (auth + permission)
    -> Service (rules, Prisma, audit, ticket activity)
      -> PostgreSQL / private attachment storage
```

Pages are dynamic. The root layout sets `dynamic = "force-dynamic"` so a production build does not try to prerender screens that need the database.

## Layout

| Path | Responsibility |
| --- | --- |
| `src/app/(app)` | Signed-in shell: dashboard, `/tickets/*`, `/admin/*` |
| `src/app/login` | Sign-in and required password change |
| `src/components` | Shell, navigation, administration and ticket forms |
| `src/server/services` | Business rules and database access |
| `src/server/tickets` | Numbering, workflow map, ticket access helpers, seed data |
| `src/server/knowledge` | Article numbering, lifecycle map, category seed |
| `src/server/storage` | Attachment storage abstraction (local private disk) |
| `src/server/access` | Permission catalogue, guards, and department scope |
| `src/server/auth` | Cookies, password hashing, current user |
| `src/server/actions` | Mutations invoked by forms |
| `prisma` | Schema, migrations, seed |

## Authentication

A successful sign-in stores a random session token in the `helpdesk_session` cookie and stores only the SHA-256 hash of that token in `sessions`. The cookie is `HttpOnly` and `SameSite=Lax`. `Secure` is set when `NODE_ENV` is `production`. Logout and password reset set `revokedAt`. Expired or revoked rows are rejected.

## Authorisation

Permissions live in `src/server/access/catalog.ts` and are copied into the database by `syncAccessCatalog`. Services call `assertPermission` before they read or write. Navigation hides links the user cannot open, but hiding a link is not the control: the page and the action both check again.

Ticket visibility is enforced in ticket services:

1. `tickets.read` — organisation-wide
2. `tickets.read_department` — requester department in the actor’s visible department tree
3. `tickets.read_own` — requester is the actor
4. Technicians without `tickets.read` may also see tickets assigned to them or unassigned queue items

Internal notes and internal attachments require `tickets.internal_note`.

Department heads who do not also hold System Administrator, IT Manager, or IT Technician are limited to their department and its descendants for organisation reads. Ticket department scope uses the same helper.

## Tickets

Ticket numbers use `ticket_number_sequences` with `INSERT … ON CONFLICT DO UPDATE … RETURNING` inside the create transaction (`INC-{year}-{6 digits}`). Status changes follow `TICKET_TRANSITIONS` in `src/server/tickets/workflow.ts`. Priority is calculated from `ticket_priority_rules` unless an authorised override is recorded with a reason.

Ticket history is stored in `ticket_activities` (append-only in application code). Significant actions also write to `audit_logs`.

## Attachments

Files are stored under `.data/attachments` outside the public web tree. Storage is abstracted in `src/server/storage` so a later object-store driver can replace the local driver. Downloads are authorised per attachment. Allowed types: PNG, JPEG, WebP, PDF, plain text. Maximum size: 5 MB.

## Audit

Services call `writeAudit` after a successful change. Metadata is passed through `redact` so passwords, hashes, tokens, and secrets are not stored. There is no update or delete function for audit rows.

## Knowledge Base (Phase 3A–3B)

Services under `src/server/services/knowledge-*-service.ts` enforce the approved RBAC matrix and article workflow (`DRAFT` → `IN_REVIEW` → `APPROVED` → `PUBLISHED` → `ARCHIVED`). UI routes live under `/knowledge/*` with Server Actions in `src/server/actions/knowledge-*-actions.ts`. Published-only search and `listArticlesForRetrievalIndex` remain the retrieval boundaries for RAG. Attachments use private storage under `.data/attachments/knowledge/` and `/api/knowledge/attachments/[id]`.

Phase 3C adds provider-independent AI adapters under `src/server/ai/` and services for configuration, indexing, retrieval, and grounded answers. Embeddings are stored as JSON float arrays in PostgreSQL (`document_embeddings`) because pgvector is not available in the current local PostgreSQL 19 image; similarity is computed in application code.

Phase 3D adds the AI Assistant UI at `/ai-assistant`, conversation persistence (`ai_conversations`, `ai_conversation_messages`, `ai_message_feedback`), and Server Actions that call Phase 3C orchestration. Users only access their own conversations.

Phase 3E adds user-confirmed AI-to-Ticket: draft preparation, review UI, and idempotent submission through the existing Ticket Service (`source: AI`, conversation `aiSessionRef`). Tickets are never created without explicit confirmation.

SYSTEM_ADMIN and IT_MANAGER manage content. TECHNICIAN, EMPLOYEE, and DEPARTMENT_HEAD may only read published articles and submit feedback. `ai.use` / `ai.configure` / `ai.analytics` are in the permission catalogue; no AI runtime yet.

## What is not implemented yet

AI providers and RAG (3C), Assistant chat UI (3D), AI-to-ticket (3E), assets registry, SLA engine, and reports. Nullable AI fields remain on tickets for later integration only.
