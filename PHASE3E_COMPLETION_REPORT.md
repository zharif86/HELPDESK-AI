# Phase 3E – Completion Report

**Project:** AI IT Helpdesk  
**Authorisation:** Phase 3E + post-implementation idempotency verification  
**Date:** 28 Nov 2026  

---

## 1. Executive summary

Phase 3E delivers a **user-confirmed AI-to-Ticket** workflow:

- Prepare an editable draft from an owned AI conversation.
- Review/edit fields in the AI Assistant UI.
- Require explicit **Confirm and Submit Ticket**.
- Create the ticket **only** through the existing Phase 2 `createTicket` Ticket Service.
- Enforce server-side **at-most-one ticket per idempotency key** with recovery when submission finalisation fails after ticket create.

External AI providers remain disabled. **Phase 3F was not started.**

**Post-implementation verification (this update):** Idempotency gaps were remediated. Guarantees below are those proven by code + targeted tests — **not** claimed as distributed exactly-once delivery.

---

## 2. Implemented workflow

1. User troubleshoots in `/ai-assistant`.
2. **Prepare ticket** builds a draft + unique `idempotencyKey` (no ticket yet).
3. User edits title, description, category, impact/urgency, optional equipment/location.
4. Explicit confirm (`confirm=yes`) submits.
5. Integration service claims the submission (`SUBMITTING`), calls `createTicket(..., { source: "AI", aiSessionRef, aiIdempotencyKey, ... })`.
6. Success finalises submission to `SUBMITTED`; duplicates/reconciles return the existing ticket.

Resolved chats are not auto-ticketed; preparation is user-initiated.

---

## 3. Architecture and service integration

```
UI TicketDraftPanel
  -> prepareAiTicketDraftAction / confirmAiTicketAction
  -> ai-ticket-service
      -> ownership (ai.use) + tickets.create
      -> createTicket (ticket-service)  // authoritative create path
      -> ai_ticket_submissions + tickets.ai_idempotency_key + audit_logs
```

No direct inserts into `tickets` from the AI module except via `createTicket`.

**Transaction boundary:** Ticket Service keeps its own create transaction. Submission claim/finalisation are separate DB operations. Shared single-transaction create+finalise was **not** used, because Ticket Service owns numbering/activity rules. Recovery uses unique `tickets.ai_idempotency_key` + reconcile on retry.

---

## 4. Ticket field mapping

| Draft / AI field | Ticket Service input / options |
| --- | --- |
| title, description | createTicket Zod fields |
| categoryId / subcategoryId | validated via `assertCategoryAssignable` |
| impact / urgency | user-editable; priority from `resolvePriority` |
| affectedEquipment, assetTag, incidentLocationId, contacts | optional createTicket fields |
| conversation id | `options.aiSessionRef` (server-only) |
| troubleshooting summary | `options.aiDiagnosticSummary` |
| suggested category / priority | `aiSuggestedCategoryId` / `aiSuggestedPriority` |
| source | forced `AI` via server options (not client mass-assignment) |
| idempotency key | `options.aiIdempotencyKey` (unique on tickets) |
| requester | always `actor.id` |

Priority is **not** taken as a free-form client override; it is computed from impact/urgency as in Phase 2.

---

## 5. Database and migration

**Migrations (additive only; prior migrations untouched):**

1. `20261128160000_phase3e_ai_to_ticket` — `ai_ticket_submissions`
2. `20261128170000_phase3e_ticket_idempotency_key` — nullable unique `tickets.ai_idempotency_key`

Table `ai_ticket_submissions`:

- unique `idempotency_key`
- status `DRAFT | SUBMITTING | SUBMITTED | FAILED`
- optional unique `ticket_id`, `ticket_number`
- `draft_payload` JSON, `troubleshooting_summary`
- FK to conversation + owning user

Applied to `helpdesk` and `helpdesk_test`. No resets; no data deletion; ticket numbering/workflow rules unchanged.

---

## 6. Idempotency design (verified)

1. Each draft receives a server-generated UUID `idempotencyKey`.
2. Confirm looks up by key; if `SUBMITTED`, returns existing ticket + `ai.ticket.duplicate_rejected` audit.
3. **Before** treating `SUBMITTING` as in-flight, look up `tickets` by `ai_idempotency_key` and reconcile submission → `SUBMITTED` if a ticket already exists.
4. Fresh `SUBMITTING` (age &lt; 120s) with **no** ticket → reject retry (`AppError`); **not** auto-marked safe to create again.
5. Stale `SUBMITTING` with **no** ticket → mark `FAILED` (audited) then allow claim/retry.
6. Claim `DRAFT|FAILED → SUBMITTING` via `updateMany` (concurrent second claim gets count 0).
7. `createTicket` persists `aiIdempotencyKey`; unique index rejects a second ticket for the same key (P2002 → reconcile).
8. After successful create, finalise submission. If finalisation fails, return the created ticket to the client, audit `ai.ticket.finalisation_deferred`, leave submission recoverable; **never** mark `FAILED` when a ticket for the key exists.
9. `FAILED` (only after verified no ticket) is retryable with the same key.

Button disabling alone is not relied upon.

### Guarantees actually provided

| Guarantee | Status |
| --- | --- |
| Same idempotency key never creates more than one ticket | **Yes** (unique ticket key + claim + reconcile); covered by tests 1, 3–5, 8 |
| Ticket recoverable if submission status update fails | **Yes** (key lookup + reconcile / deferred finalisation); tests 2–3 |
| Retry identifies already-created ticket | **Yes**; tests 2, 3, 5, 8 |
| Stale `SUBMITTING` safe recovery | **Yes** — fail only after verifying no ticket; test 6 |
| Ambiguous fresh `SUBMITTING` not auto-retried | **Yes**; test 6 |
| Ownership / requester checks preserved | **Yes**; cross-user deny test |
| Ticket Service business rules preserved | **Yes** (still sole writer) |
| Audit accuracy | **Yes** (create / fail / duplicate / reconcile / deferred / stale) |
| Exactly-once end-to-end delivery | **Not claimed** — at-most-one ticket + eventual submission reconcile |

---

## 7. Required failure scenarios (verification)

| # | Scenario | Result | Test |
| --- | --- | --- | --- |
| 1 | Ticket create + submission update succeed | Pass | `1. creates a ticket and marks submission SUBMITTED on success` |
| 2 | Ticket create succeeds; submission update fails | Pass — ticket returned; retry reconciles | `2. recovers when ticket exists but submission finalisation failed` |
| 3 | Crash after create, before submission update | Pass — retry reconciles | `3. reconciles after crash between ticket create and submission update` |
| 4 | Two concurrent confirms, same key | Pass — one ticket | `4. concurrent confirmations with the same key create only one ticket` |
| 5 | Retry after network timeout | Pass — same ticket, `duplicate` | `5. retry after simulated network timeout returns the same ticket` |
| 6 | Remains `SUBMITTING` after unexpected failure | Pass — fresh blocked; stale+no ticket → `FAILED` then create | `6. fresh SUBMITTING is not auto-retried; stale SUBMITTING without ticket becomes FAILED` |
| 7 | `FAILED` submission retried | Pass — one ticket | `7. FAILED submission can be retried and creates exactly one ticket` |
| 8 | Previously submitted key submitted again | Pass — existing ticket | `8. previously submitted key returns the existing ticket without creating another` |

---

## 8. Permission matrix

| Step | Required |
| --- | --- |
| Use assistant | `ai.use` |
| Prepare / confirm ticket | `ai.use` + `tickets.create` |
| Conversation access | Owner only |
| Requester | Authenticated actor only |

AI use does not grant extra ticket admin rights. No internal notes are written by AI.

---

## 9. Audit events

| Action | When |
| --- | --- |
| `ai.ticket.draft_prepared` | Draft created |
| `ai.ticket.confirmation_received` | Confirm received |
| `ai.ticket.created` | After Ticket Service success + submission finalised |
| `ai.ticket.creation_failed` | After Ticket Service failure **and** no ticket for key |
| `ai.ticket.duplicate_rejected` | Idempotent replay of `SUBMITTED` |
| `ai.ticket.submission_reconciled` | Submission bound to existing ticket by key |
| `ai.ticket.finalisation_deferred` | Ticket created; submission update failed |
| `ai.ticket.stale_submitting_failed` | Stale `SUBMITTING` marked `FAILED` after no-ticket check |
| `ticket.created` | Existing Ticket Service audit (includes `source`, `aiSessionRef`, `aiIdempotencyKey`) |

---

## 10. Security controls

- Ownership checks on conversation/submission.
- Explicit confirmation enum `yes`.
- Zod validation; category/location rules via Ticket Service.
- No client-controlled requester or `source`.
- Prompt injection cannot skip confirmation UI/action.
- Failed creates (no ticket) are not reported as success; create-then-finalise-fail returns the real ticket and reconciles on retry.
- External provider kill-switch unchanged; mock AI only in tests.

---

## 11. Files added and modified

### Added

- `src/server/services/ai-ticket-service.ts`
- `src/server/actions/ai-ticket-actions.ts`
- `src/server/validators/ai-ticket.ts`
- `src/components/ai/ticket-draft-panel.tsx`
- `prisma/migrations/20261128160000_phase3e_ai_to_ticket/migration.sql`
- `prisma/migrations/20261128170000_phase3e_ticket_idempotency_key/migration.sql`
- `tests/phase3e-ai-ticket.test.ts`
- `PHASE3E_COMPLETION_REPORT.md`

### Modified (selected)

- `src/server/services/ticket-service.ts` (`CreateTicketOptions.aiIdempotencyKey`)
- `src/server/services/ai-ticket-service.ts` (reconcile / stale / deferred finalisation)
- `src/components/ai/assistant-chat.tsx`, AI assistant pages
- `prisma/schema.prisma`, `tests/helpers.ts`
- Docs: CHANGELOG, ARCHITECTURE, DATABASE_DESIGN, AI_ARCHITECTURE, AI_SECURITY, SECURITY

---

## 12. Full automated test results (post-verification)

| Suite | Result |
| --- | --- |
| Vitest | **Pass** — 13 files, **74** tests |
| Phase 3E | Original flows + 8 idempotency failure scenarios |

Regression: Phase 1–3D suites included in the same run. Synthetic / mock AI only.

---

## 13. TypeScript, ESLint, Prisma

| Check | Result |
| --- | --- |
| `npm run typecheck` | **Pass** |
| `npm run lint` | **Pass** |
| `npx prisma validate` | **Pass** |
| migrate deploy (`helpdesk` + `helpdesk_test`) | **Pass** |

---

## 14. Manual browser testing instructions

1. Apply migrations; start app.
2. As admin, enable **mock** AI (do not set `AI_ALLOW_EXTERNAL_PROVIDERS`).
3. As employee, chat in AI Assistant, then **Prepare ticket**.
4. Edit draft fields; cancel once to confirm no ticket.
5. Confirm and Submit; open the ticket link; verify `source` AI behaviour in detail/audit as available.
6. Resubmit same confirmation (or refresh retry) and confirm no second ticket.
7. As another user, ensure the conversation/submission is inaccessible.

---

## 15. Known limitations

1. Category suggestion is keyword heuristic against active root categories — not ML.
2. Impact/urgency default to MEDIUM; user must adjust.
3. Asset module still absent (`assetId` unused).
4. One draft submission at a time per prepare click; multiple genuine tickets require new prepare flows (new idempotency keys).
5. Real external AI providers still not activated.
6. No streaming / automatic “resolved → no ticket” chat branching beyond UI copy.
7. Submission row and ticket row are not one DB transaction; correctness relies on unique key + reconcile (at-most-one ticket, not exactly-once messaging).

---

## 16. Confirmations

- **No external AI provider calls** occurred; mock providers only.
- **No organisational content** sent to OpenAI/Gemini/other vendors.
- **Phase 3F was not started.**

---

## 17. Stop condition

Phase 3E idempotency verification and remediation are complete. Awaiting explicit project-owner approval before any further phase (including Phase 3F).
