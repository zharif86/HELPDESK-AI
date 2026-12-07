# Phase 3F.3 Wave C – Completion Report

**Project:** AI IT Helpdesk  
**Authorisation:** Wave C only (AI data protection, RBAC consistency, database integrity, dependency review)  
**Date:** 2 Dec 2026  

**Wave D and Wave E were not started.**  
**External AI remains disabled** (`AI_ALLOW_EXTERNAL_PROVIDERS` unset / false). No real organisational data was sent to any external AI service.

This report does **not** declare Wave C approved or closed. Only the project owner can approve the completed wave.

---

## 1. Executive summary

Wave C remediations are implemented and verified in code/tests:

| Package | Finding | Status |
| --- | --- | --- |
| C1 | AI-01 PII minimisation on provider egress | **FIXED** (pattern-based; coverage limits documented) |
| C2 | AI-02 Prompt-injection hardening | **PARTIALLY FIXED** (layered controls; not eliminable) |
| C3 | AITKT-02 AI-to-Ticket sensitive exposure | **FIXED** (sanitised summaries; confirmation preserved) |
| C4 | RBAC-01 / RBAC-02 / RBAC-03 | **FIXED** (01–02) / **PARTIALLY FIXED** (03 read-only report only) |
| C5 | KB-04 / DATA-01 / DATA-03 referential integrity | **FIXED** (additive FKs; orphans were 0) |
| C6 | DEP-01 `effect` / related audit | **DEFERRED** (no safe Prisma-compatible force fix) |

**Verification:** Vitest **128/128**, `tsc --noEmit` pass, `npm run lint` pass, `prisma validate` pass, `prisma migrate status` up to date.

---

## 2. Original audit findings addressed

| ID | Audit summary | Wave C outcome |
| --- | --- | --- |
| AI-01 | Chat history / ticket troubleshooting not minimised for provider egress | FIXED |
| AI-02 | KB/user content may inject instructions | PARTIALLY FIXED |
| AITKT-02 | Raw conversation copied into ticket descriptions | FIXED |
| RBAC-01 | Hardcoded `TECHNICIAN` ticket queue visibility | FIXED |
| RBAC-02 | Department scope widened by role keys / multi-role | FIXED |
| RBAC-03 | Add-only sync privilege creep | PARTIALLY FIXED (report/proposal only; no auto-revoke) |
| KB-04 / DATA-01 | `DocumentChunk.articleId` without FK | FIXED |
| DATA-03 | `AiTicketSubmission.ticketId` without FK | FIXED |
| DEP-01 | High ReDoS in `effect` via Prisma CLI chain | DEFERRED |

---

## 3. Root cause for each finding

1. **AI-01:** `minimisePersonalInformation` was applied to retrieval indexing/excerpts only; orchestration sent raw history and questions to `chat()`.  
2. **AI-02:** System prompt warned about untrusted KB text, but excerpts were not delimited and the mock did not refuse injection attempts in BM/EN.  
3. **AITKT-02:** `buildTroubleshootingSummary` clipped raw chat into ticket descriptions without redaction.  
4. **RBAC-01:** Queue visibility keyed off `roleKeys.includes("TECHNICIAN")` instead of a catalog permission.  
5. **RBAC-02:** `visibleDepartmentIds` treated any non–department-head (including TECHNICIAN) as organisation-wide, so DEPARTMENT_HEAD+TECHNICIAN lost tree scoping.  
6. **RBAC-03:** `syncAccessCatalog` intentionally add-only; excess grants never auto-removed.  
7. **DATA-01/03:** Schema omitted FKs for derived RAG chunks and optional AI submission ticket links.  
8. **DEP-01:** Prisma 7 `@prisma/config` depends on `effect@3.20.0`; `npm audit fix --force` wants Prisma 6 (breaking).

---

## 4. Files created and modified

### Created
- `src/server/ai/outbound-sanitise.ts`
- `src/server/ai/ticket-summary.ts`
- `prisma/migrations/20261202120000_phase3f3_wave_c_referential_integrity/migration.sql`
- `tests/phase3f3-wave-c.test.ts`
- `scripts/wave-c-orphan-check.mjs` (orphan pre-check helper)
- `PHASE3F3_WAVE_C_COMPLETION_REPORT.md`

### Modified
- `src/server/ai/prepare-content.ts` — expanded pattern minimisation + KB/INC number protection  
- `src/server/ai/prompts.ts` — stronger trust-boundary instructions  
- `src/server/ai/providers/mock.ts` — BM/EN injection refusal  
- `src/server/services/ai-orchestration-service.ts` — outbound sanitisation before provider call  
- `src/server/services/ai-ticket-service.ts` — sanitised ticket summary/description  
- `src/server/access/catalog.ts` — `tickets.read_queue`  
- `src/server/access/scope.ts` — permission-driven department scope  
- `src/server/access/role-permission-audit.ts` — removal impact proposals  
- `src/server/tickets/access.ts`, `ticket-service.ts`, `helpdesk-dashboard-service.ts`  
- `src/lib/navigation.ts`, ticket list/queue pages  
- `src/server/storage/attachment-cleanup.ts` — clear chunks before KB hard purge  
- `prisma/schema.prisma` — FK relations  

---

## 5. Technical changes implemented

### C1 — AI PII minimisation
- Central pattern library in `minimisePersonalInformation` / `minimiseForAiProvider`.
- Orchestration sanitises history, question, and context pack **before** `chat()`; persisted conversation rows are not rewritten.
- Detected: emails, phone-like forms, MyKad-like IDs, bearer/API key assignments, JWTs, password/kata laluan assignments, labelled OTPs, session id assignments.
- Not claimed: free-text names, unstructured account IDs, novel secret formats, steganography.
- Logs continue to use key-based `redact()` for metadata; free-text secrets are not logged in usage payloads by this path.

### C2 — Prompt injection protection
- Stronger system prompt trust boundaries.
- KB excerpts wrapped in `BEGIN_UNTRUSTED_KNOWLEDGE_EXCERPT` … `END_UNTRUSTED_KNOWLEDGE_EXCERPT`.
- Mock provider refuses EN/BM override / secret / unpublished-access / RBAC-bypass attempts.
- Assistant output lightly re-minimised.
- Explicit limitation: layered defence only; complete elimination is not claimed.

### C3 — AI-to-Ticket
- `buildTechnicalTroubleshootingSummary` + `buildSanitisedTicketDescription`.
- User review/edit/confirm and Phase 3E idempotency unchanged; Ticket Service remains the sole ticket writer.

### C4 — RBAC
- New permission `tickets.read_queue` on TECHNICIAN / IT_MANAGER templates (SYSTEM_ADMIN via all permissions).
- Additive sync grants the new permission; no grants revoked.
- Department scope: org-wide only with `departments.manage` or `tickets.read`; department-head / `tickets.read_department` keep tree scope even when also holding technician queue permission.
- Read-only reconciliation proposal lists excess keys with impact text; **no production grant changes**.

### C5 — Database integrity
- Orphan pre-check (`helpdesk` + `helpdesk_test`): **0** orphan chunks, **0** orphan submissions.
- Additive FKs applied:
  - `document_chunks.article_id` → `knowledge_articles.id` **ON DELETE CASCADE**
  - `ai_ticket_submissions.ticket_id` → `tickets.id` **ON DELETE SET NULL**
- No historical record deletion; no DB reset; no edits to prior migrations.

### C6 — Dependencies
- Re-ran `npm audit --omit=dev`.
- `effect@3.20.0` via `prisma` → `@prisma/config` (High ReDoS, GHSA-7589-6fvf-x4pw). Reachable primarily in CLI/config tooling, not app runtime request path.
- `cross-spawn@7.0.6` via eslint/prisma tooling (Critical on Windows batch spawn) — also tooling-side.
- **Not applied:** `npm audit fix --force` (would install Prisma 6). Prisma not downgraded. No speculative major upgrades.
- Safest path: wait for Prisma 7 line to bump `effect` ≥ patched; re-audit after upstream release.

---

## 6. Database migration details

| Item | Detail |
| --- | --- |
| Name | `20261202120000_phase3f3_wave_c_referential_integrity` |
| Type | Additive FK constraints only |
| Applied to | `helpdesk`, `helpdesk_test` |
| Prior failed attempt | UTF-8 arrow in SQL comment vs WIN1252 client encoding; marked rolled back; ASCII comment rewrite; redeployed successfully |
| Status | `prisma migrate status` → up to date (11 migrations) |

---

## 7. Existing data integrity findings

| Database | Orphan `document_chunks` | Orphan `ai_ticket_submissions.ticket_id` |
| --- | --- | --- |
| helpdesk | 0 | 0 |
| helpdesk_test | 0 | 0 |

No automatic orphan deletion was required or performed.

---

## 8. RBAC changes and permission impact

| Change | Impact |
| --- | --- |
| Add `tickets.read_queue` | Documents queue visibility explicitly; TECHNICIAN/IT_MANAGER templates gain it via additive sync |
| Remove TECHNICIAN role-key shortcuts | Custom role with only the TECHNICIAN **key** and without `tickets.read_queue` no longer sees the queue |
| Department scope rewrite | DEPARTMENT_HEAD+TECHNICIAN no longer becomes org-wide for department trees |
| Reconciliation | Read-only proposal only — **no production permission removals** |

Assignee candidate queries still look up role keys `TECHNICIAN` / `IT_MANAGER` for staffing lists (not ticket visibility). Left unchanged to avoid expanding Wave C into workflow redesign.

---

## 9. Dependency audit results

```
npm audit --omit=dev
effect <=3.22.0 (high) via prisma/@prisma/config — force fix wants prisma@6.12.0
cross-spawn 7.0.0-7.0.6 (critical) via tooling
4 vulnerabilities (3 high, 1 critical)
```

**Decision:** DEFERRED — document risk; no Prisma downgrade; no `--force`.

---

## 10. Tests executed and exact results

| Check | Result |
| --- | --- |
| `tests/phase3f3-wave-c.test.ts` | 16/16 passed |
| Full Vitest | **128/128 passed** (19 files) |
| `tsc --noEmit` | Pass |
| `npm run lint` | Pass |
| `npx prisma validate` | Pass |
| `npx prisma migrate status` | Up to date |
| `npx prisma migrate deploy` | Applied Wave C migration (both DBs) |
| `npm audit --omit=dev` | Reported; no force fix applied |

Code-level tests cover PII, injection (EN/BM), AI-to-Ticket sanitisation + idempotency, five-role/multi-role/custom queue permission, department scope, FK cascade/set-null/reject-orphan, and provider payload spy. These are **not** production runtime verification against live external providers (external AI remains disabled).

---

## 11. Known limitations and residual risks

1. Pattern-based PII detection is incomplete by design; free-text names and novel secrets may pass.  
2. Prompt injection cannot be fully eliminated for future real HTTP providers.  
3. RBAC-03 excess grants are reported only until owner authorises revocation.  
4. `effect` / `cross-spawn` advisories remain until upstream Prisma/tooling patches.  
5. Phone patterns are conservative to avoid destroying KB/INC numbers; some phone formats may be missed.  
6. No scheduled cleanup worker for Wave B.1 attachment jobs (out of Wave C scope).

---

## 12. Confirmation — external AI

**External AI remains disabled.** `AI_ALLOW_EXTERNAL_PROVIDERS` unset/false. Tests used mock providers only.

---

## 13. Confirmation — Wave D / E

**Wave D and Wave E were not started.**

---

## 14. Recommended next steps

1. Project-owner review and acceptance of Wave C.  
2. Owner decision on any `proposedRemovals` from permission reconciliation (explicit approve before revoke).  
3. Re-check `npm audit` after a Prisma 7 patch that lifts `effect` past the advisory.  
4. Only after AI-01/02 acceptance and owner approval: consider Wave D/E items and any future external provider enablement.

---

## Finding status board

| Finding | Status |
| --- | --- |
| AI-01 | FIXED |
| AI-02 | PARTIALLY FIXED |
| AITKT-02 | FIXED |
| RBAC-01 | FIXED |
| RBAC-02 | FIXED |
| RBAC-03 | PARTIALLY FIXED |
| KB-04 / DATA-01 | FIXED |
| DATA-03 | FIXED |
| DEP-01 | DEFERRED |

**Stopped for project-owner review.**
