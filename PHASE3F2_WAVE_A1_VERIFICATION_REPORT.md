# Phase 3F.2 Wave A.1 – Verification & Residual Risk Closure Report

**Project:** AI IT Helpdesk  
**Authorisation:** Wave A.1 only  
**Date:** 30 Nov 2026  

**Wave B, C, D and E were not started.**  
No database reset, no applied-migration edits, no permission changes, no external AI calls, no historical row mutation in production data.

---

## 1. Logout HTTP / cookie verification

### Evidence class

| Claim | Evidence type |
| --- | --- |
| Cookie clear **name / path / attributes** | Pure options helpers + route-handler integration capturing `cookies().set(...)` |
| POST revoke + clear | Route handler `POST` invoked with mocked Next cookie jar |
| GET active vs orphan policy | Route handler `GET` with mocked jar |
| Server Action logout sequence | Same revoke + `clearSessionCookie` path used by `logoutAction` |
| Live browser Set-Cookie header capture | **Not performed** — do not treat as browser-verified |

Tests: `tests/phase3f2-wave-a1-verification.test.ts`

### Results

| Check | Result |
| --- | --- |
| 1. POST logout revokes current DB session | **Pass** — `revokedAt` set; `resolveSession` null |
| 2. POST clears cookie with correct name/path/attributes | **Pass** — jar `set("helpdesk_session", "", { httpOnly, sameSite: "lax", path: "/", maxAge: 0, secure: NODE_ENV===production })` |
| 3. logoutAction-equivalent revokes + clears cookie | **Pass** — same helpers as `logoutAction` |
| 4. Revoked session cannot authenticate | **Pass** — `resolveSession` returns null |
| 5. GET does not revoke/clear active session cookie | **Pass** — `revokedAt` null; cookie value unchanged; no `maxAge: 0` |
| 6. GET may clear orphan/invalid cookie | **Pass** — orphan token cleared with clear options |
| Cross-origin POST rejected | **Pass** — HTTP 403; session not revoked |

Cookie name: `helpdesk_session` (`SESSION_COOKIE` / `SESSION_COOKIE_NAME`).

### Source support

- `src/server/auth/session-cookie-options.ts` — shared set/clear option builders  
- `src/server/auth/cookie.ts` — uses those builders  
- `src/app/api/auth/session/end/route.ts` — GET/POST policy unchanged in behaviour; exercised by tests  

---

## 2. Historical activity data assessment

### Live database inspection

Script: `scripts/inspect-attachment-activity.mjs`

| Database | `ticket.attachment_uploaded` rows |
| --- | --- |
| `helpdesk` | **0** |
| `helpdesk_test` | **0** (truncated by tests) |

No live historical attachment activity rows exist to backfill today.

### Schema / code classification reliability

From Phase 2D through Wave A, `uploadTicketAttachment` wrote activity metadata including:

- `attachmentId`
- `mimeType`
- `isInternal`

Wave A changed only the **summary** text for internal uploads (generic phrase; no filename). Metadata continued to carry `isInternal` + `attachmentId`.

**Reliable classifiers (no DB mutation required):**

1. `metadata.isInternal === true`  
2. Join `metadata.attachmentId` → `ticket_attachments.is_internal` (authoritative)  
3. Summary matching `Internal attachment uploaded.` (Wave A+)

**Regex-only filename heuristics are not relied on as the sole control.**

### Code change (Wave A.1)

`src/server/tickets/activity-visibility.ts` (async filter used by `getTicket`):

- Applies the classifiers above for viewers without `tickets.internal_note`  
- Preserves public attachment activity  
- Counts “unresolved” attachment activities that lack both `isInternal` and a resolvable `attachmentId` (theoretical residual)

### Uncertainty / migration stance

| Scenario | Assessment |
| --- | --- |
| Rows with `attachmentId` (with or without `isInternal` in metadata) | **Classifiable** via join — covered |
| Rows with `metadata.isInternal` | **Classifiable** — covered |
| Rows with neither `isInternal` nor `attachmentId` | **Not reliably classifiable** without guessing from filename text |
| Current live DBs | **Zero** such rows observed |

**No historical data mutation performed.**  
If future environments contain unclassifiable rows, recommended safe strategy (requires separate approval):

1. Report count of unresolved activities.  
2. Prefer additive backfill: set `metadata.isInternal` from `ticket_attachments` where `attachmentId` exists.  
3. Only if orphaned activities remain with filenames and no attachment row: redact summary to a generic phrase via audited migration — never hide all attachment history indiscriminately.

Synthetic test proves join-based hiding of legacy filename summaries:  
`hides legacy filename summaries when metadata.attachmentId joins an internal attachment`.

---

## 3. Attachment upload entry-point inventory

| Entry point | Path | Uses `resolveAttachmentContent`? |
| --- | --- | --- |
| Ticket Server Action | `uploadTicketAttachmentAction` → `uploadTicketAttachment` | **Yes** |
| Ticket UI form | `components/tickets/attachment-form.tsx` → action above | **Yes** (via service) |
| KB Server Action | `uploadKnowledgeAttachmentAction` → `uploadKnowledgeAttachment` | **Yes** |
| KB UI form | `components/knowledge/attachment-form.tsx` → action above | **Yes** (via service) |
| Ticket download API | `GET /api/tickets/attachments/[id]` | N/A (download only) |
| KB download API | `GET /api/knowledge/attachments/[id]` | N/A (download only) |

**Shared helper:** `src/server/files/content-type.ts` (`resolveAttachmentContent` / `detectAllowedAttachmentMime`).

**Legacy `sniffMime`:** removed from application source; references remain only in audit/docs history — **not an active bypass**.

**Direct `storage.put`:** only after content resolution in the two upload services above. No alternate upload writers found under `src/`.

---

## 4. Source changes made (Wave A.1)

| File | Change |
| --- | --- |
| `src/server/auth/session-cookie-options.ts` | **New** — cookie set/clear option builders |
| `src/server/auth/cookie.ts` | Use shared options |
| `src/server/tickets/activity-visibility.ts` | **New** — async activity filter with attachment join |
| `src/server/tickets/access.ts` | Removed sync filter (moved) |
| `src/server/services/ticket-service.ts` | Await async activity filter |
| `tests/phase3f2-wave-a1-verification.test.ts` | **New** — HTTP/cookie + historical join tests |
| `scripts/inspect-attachment-activity.mjs` | **New** — read-only DB inspection helper |
| `PHASE3F2_WAVE_A1_VERIFICATION_REPORT.md` | This report |

---

## 5. Tests executed and actual results

| Command | Result |
| --- | --- |
| `npx vitest run tests/phase3f2-wave-a1-verification.test.ts tests/phase3f2-wave-a.test.ts` | **Pass** (16) |
| `npm test` | **Pass** — 15 files, **90** tests |
| `npm run typecheck` | **Pass** |
| `npm run lint` | **Pass** |
| `npx prisma validate` | **Pass** |
| `npx prisma migrate status` (helpdesk) | **Up to date** — 8 migrations, none pending |

---

## 6. Remaining risks and limitations

1. **Not browser-verified** — Set-Cookie was asserted via Next `cookies().set` option capture in route-handler tests, not via a real browser network panel.  
2. **`logoutAction` CSRF** still relies on Next.js Server Action Origin checks (not re-tested as a full Server Action HTTP round-trip in Vitest).  
3. **Theoretical unresolved activities** without `isInternal` / `attachmentId` would remain visible to avoid indiscriminate hiding — none present in live DBs inspected.  
4. Wave B items (ticket Content-Disposition hardening, CSP/HSTS, etc.) remain open.

---

## 7. Explicit confirmation

| Item | Status |
| --- | --- |
| Wave A.1 verification | Complete |
| Historical DB mutation | **Not performed** (not required on inspected DBs) |
| Wave B | **Not started** |
| Wave C / D / E | **Not started** |
| External AI | **Not enabled** |

Awaiting project-owner review.
