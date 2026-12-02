# Phase 3F.2 Wave A – Completion Report

**Project:** AI IT Helpdesk  
**Authorisation:** Wave A only (AUTH-01, FILE-01, TKT-01 / TKT-04)  
**Date:** 30 Nov 2026  

**Wave B, C, D and E were not started.**  
External AI providers were not enabled. No database reset, permission changes, or applied-migration edits occurred.

---

## 1. Executive summary

Wave A security blockers are **implemented and verified** by automated tests:

1. **AUTH-01** — State-changing logout no longer occurs via GET. Valid sessions are revoked only through `logoutAction` (Server Action) or `POST /api/auth/session/end` (same-origin checked). GET clears orphan cookies only.
2. **FILE-01** — Ticket and Knowledge Base uploads detect MIME from content (magic bytes / explicit text policy). Client `file.type` is ignored. Extension must match detected type.
3. **TKT-01 / TKT-04** — Internal attachment activity uses a generic summary (no filename). `getTicket` filters internal-note and internal-attachment activities for callers without `tickets.internal_note`.

Full suite: **83/83** tests passed. Typecheck, ESLint, and Prisma validate passed. **No migration required.**

---

## 2. Findings confirmed before implementation

| ID | Confirmed root cause |
| --- | --- |
| AUTH-01 | `GET /api/auth/session/end` called `clearSessionCookie()` only; `logoutCurrentSession` (sets `revokedAt`) was unused on that path. UI logout via `logoutAction` already revoked correctly. |
| FILE-01 | `sniffMime` in ticket and KB attachment services fell back to client `file.type` when magic bytes did not match. |
| TKT-01 | Activity summary `Attachment uploaded: ${originalName}` for all uploads, including `isInternal: true`. |
| TKT-04 | `getTicket` returned all activities; UI rendered them without `canReadInternalNotes` filtering. |

---

## 3. Files changed and purpose

| File | Purpose |
| --- | --- |
| `src/app/api/auth/session/end/route.ts` | GET = orphan-cookie clear only; POST = same-origin revoke + clear |
| `src/server/services/auth-service.ts` | Added `prepareGetSessionEnd` |
| `src/server/actions/auth-actions.ts` | Documented Server Action logout as primary path |
| `src/server/http/same-origin.ts` | **New** — Origin/Referer same-origin evaluator for POST logout |
| `src/server/files/content-type.ts` | **New** — Shared content-based MIME detection |
| `src/server/services/attachment-service.ts` | Use shared detector; generic internal activity summary |
| `src/server/services/knowledge-attachment-service.ts` | Use shared detector |
| `src/server/tickets/access.ts` | `filterTicketActivitiesForActor` |
| `src/server/services/ticket-service.ts` | Apply activity filter in `getTicket` |
| `tests/phase3f2-wave-a.test.ts` | **New** — Wave A coverage |
| `PHASE3F2_WAVE_A_COMPLETION_REPORT.md` | This report |

---

## 4. AUTH-01 implementation details

**Status:** Implemented and verified (service + origin helper). Cookie clear on POST/logoutAction is thin Next cookie API — behaviour covered by code path + revoke tests.

- `logoutCurrentSession` unchanged: hash token → set `revokedAt` if not already revoked → audit. Idempotent on repeat.
- `prepareGetSessionEnd(token)`: if session still resolves active → `{ clearCookie: false }`; otherwise `{ clearCookie: true }`.
- **GET** `/api/auth/session/end`: uses `prepareGetSessionEnd`; never calls logout/revoke for a valid session.
- **POST** `/api/auth/session/end`: `evaluateSameOrigin` → `logoutCurrentSession` → `clearSessionCookie` → redirect `/login`.
- **`logoutAction`**: still primary UI path; Next.js Server Action Origin CSRF applies; revoke then clear. Concurrent-session revocation on login **not** implemented (out of Wave A).

---

## 5. FILE-01 implementation details

**Status:** Implemented and verified.

- Shared `detectAllowedAttachmentMime` / `resolveAttachmentContent` in `src/server/files/content-type.ts`.
- Allowed types unchanged: PNG, JPEG, WebP, PDF, text/plain (`.txt`/`.log`).
- Binary types: magic-byte match required; PE/ELF signatures rejected.
- **text/plain policy:** no binary magic; no NUL; suspicious control chars &lt; 2% of bytes. Not a full malware/encoding scanner — documented limitation.
- Client MIME ignored. Extension must match detected content.
- Size limit 5 MB and RBAC/view checks preserved.

---

## 6. TKT-01 / TKT-04 implementation details

**Status:** Implemented and verified.

- Permission: existing `tickets.internal_note` via `canReadInternalNotes`.
- On upload: internal → summary `"Internal attachment uploaded."` (no `originalName`); public → filename retained.
- Metadata still stores `isInternal` + `attachmentId` (not shown to unauthorised via filtered activities).
- `filterTicketActivitiesForActor` removes `ticket.internal_note_added` and internal `ticket.attachment_uploaded` for unauthorised actors.
- Applied in `getTicket` (server response), not UI-only.
- Authorised managers/admins still see internal-note events and generic internal-attachment events.

---

## 7. Security implications and remaining limitations

| Area | Note |
| --- | --- |
| AUTH | Concurrent sessions still allowed across re-login (Wave B AUTH-04). In-memory rate limits unchanged. |
| FILE | text/plain is heuristic; polyglot/HTML-as-txt may still upload if extension/policy matches — mitigated by forced download + nosniff (Wave B FILE-02 still open). |
| TKT | Historical activity rows that already embedded internal filenames remain in DB; filter also hides summaries matching `/^Internal attachment uploaded/i` and `isInternal` metadata. Pre-fix rows with filename-only summaries and missing `isInternal` are a residual edge case. |
| CSRF | Explicit Origin check on POST session end; Server Actions rely on Next built-in checks. |

---

## 8. Tests executed and actual results

| Command | Result |
| --- | --- |
| `npm test` | **Pass** — 14 files, **83** tests |
| `npm run typecheck` | **Pass** |
| `npm run lint` | **Pass** |
| `npx prisma validate` | **Pass** |
| Migration status (via test prepare) | **No pending migrations** |

Wave A suite (`tests/phase3f2-wave-a.test.ts`) covers:

1. Logout revokes DB session; reuse rejected.  
2. Repeated logout safe.  
3. GET must not clear/revoke valid session (`prepareGetSessionEnd`).  
4. GET clears only for invalid/absent sessions.  
5. Cross-origin Origin rejected; same-origin OK; missing Origin/Referer rejected.  
6. Valid PNG/text content; forged MIME; forged extension; mismatched signature; unsupported; empty; oversized — tickets.  
7. Same content rules — Knowledge Base.  
8. Employee cannot see internal-note activity or internal filenames; manager can see permitted internal activity; public activity remains.

**Cookie clearing** is exercised by production code paths (`clearSessionCookie` after revoke); automated assertion is on revoke + GET clear-plan rather than inspecting Set-Cookie headers in Vitest (**implemented and verified** for revoke/GET policy; cookie jar header **not fully verified** in browser).

---

## 9. Database and migration impact

- **No new migration.**  
- **No schema changes.**  
- **No data migration.** Existing ticket activity rows unchanged; filtering is read-path + new write summaries.

---

## 10. Regression risks

- Uploads that previously relied on client MIME without matching magic bytes will now be rejected (intended).  
- Logout links that used GET `/api/auth/session/end` while still authenticated will **no longer** clear a valid session (UI uses `logoutAction` form — preserved).  
- Activity timelines for employees may show fewer events (intended).

---

## 11. Outstanding issues

Deferred to later waves (not implemented):

- Wave B: FILE-02 Content-Disposition, KB-02 reindex logging, SEC-01 CSP/HSTS, AUTH rate-limit durability, attachment disk orphans, etc.  
- Wave C+: AI PII, RBAC drift, FKs, dependency advisory.

Historical internal attachment activity rows that stored filenames without `isInternal` in metadata may still leak via summary if they do not match the legacy summary regex — **potential residual**, low volume if only Wave A+ uploads use new summaries.

---

## 12. Explicit confirmation

| Item | Status |
| --- | --- |
| AUTH-01 | Implemented and verified |
| FILE-01 | Implemented and verified |
| TKT-01 / TKT-04 | Implemented and verified |
| Cookie Set-Cookie browser proof | Implemented but not fully verified in browser |
| Wave B | **Not started** |
| Wave C / D / E | **Not started** |
| External AI | **Not enabled** |

Awaiting project-owner review before any further wave.
