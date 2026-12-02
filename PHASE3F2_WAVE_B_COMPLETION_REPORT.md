# Phase 3F.2 Wave B – Completion Report

**Project:** AI IT Helpdesk  
**Authorisation:** Wave B (B1–B6) only  
**Date:** 30 Nov 2026  

**Wave C, D and E were not started.**  
**External AI remains disabled** (`AI_ALLOW_EXTERNAL_PROVIDERS` unset/false).

---

## 1. Executive summary

Wave B security hardening is **implemented and verified**:

| Workstream | Status |
| --- | --- |
| B1 FILE-02 Content-Disposition | Implemented and verified |
| B2 KB-02 Reindex failure handling | Implemented and verified |
| B3 SEC-01 CSP Report-Only + conditional HSTS | Implemented and verified (header builders; not browser CSP violation crawl) |
| B4 AUTH-02/03 Durable login rate limits | Implemented and verified |
| B5 DATA-02 Attachment orphan handling | Implemented and verified (dry-run report only; no bulk delete) |
| B6 Full regression | **106/106** tests pass; typecheck / lint / prisma validate / migrate status pass |

Additive migration `20261130160000_phase3f2_wave_b_hardening` applied to `helpdesk` and `helpdesk_test`.

---

## 2. Confirmed audit findings (pre-implementation)

| ID | Confirmed state |
| --- | --- |
| FILE-02 | Ticket download used ad-hoc quote strip; KB used shared helper |
| KB-02 | Publish/archive/restore used `.catch(() => undefined)` on index calls |
| SEC-01 | No CSP / HSTS in `next.config.ts` |
| AUTH-02/03 | In-memory `FixedWindowLimiter`; IP limit only with `TRUST_PROXY` IP |
| DATA-02 | Upload wrote disk then DB without compensating remove; deletes could leave orphans |

---

## 3. B1 — Content-Disposition

**Implemented and verified.**

- Ticket route now uses `contentDispositionAttachment` (same as KB).
- Helper hardened: CRLF/NUL → `_`, basename-only, ASCII `filename` + RFC 5987 `filename*`.
- Tests: `tests/phase3f2-wave-b1-content-disposition.test.ts` + existing KB-R06.

Access-control / permission model unchanged.

---

## 4. B2 — Knowledge Base reindex failure handling

**Implemented and verified.**

- Additive fields on `knowledge_articles`: `retrieval_index_status`, `retrieval_indexed_at`, `retrieval_index_error` (short operational text only).
- `knowledge-index-lifecycle.ts`: safe index/remove with audit + logger; no silent swallow.
- Publication / archive / restore **lifecycle commits first**; indexing is separate and observable.
- `retryKnowledgeArticleIndexing` — idempotent retry for published articles (`knowledge.publish`).
- Unpublished/archived remain non-retrievable (existing published-ID filter + index removal).

Tests cover success, publish-with-index-failure + retry, archive removal, restore, retrieval exclusion.

---

## 5. B3 — CSP and HSTS

**Implemented and verified** (unit/header builder level).

- `Content-Security-Policy-Report-Only` via `buildAppSecurityHeaders()` in `next.config.ts`.
- Documented exceptions: `'unsafe-inline'` / `'unsafe-eval'` for Next/Turbopack; `'unsafe-inline'` styles.
- HSTS (`max-age=31536000`) only when `NODE_ENV=production` **and** `ENABLE_HSTS=true`.
- No preload / includeSubDomains.
- Dev HTTP remains without HSTS.

**Not fully verified:** live browser CSP violation report crawl of every UI workflow.

`.env.example` documents `ENABLE_HSTS` and `TRUST_PROXY`.

---

## 6. B4 — Rate-limiting durability

**Architecture (as required before implementation):**

| Topic | Decision |
| --- | --- |
| Store | PostgreSQL `rate_limit_buckets` (existing infra; no Redis) |
| Login email | Durable limiter (10 / 15 min) |
| Login IP | Durable limiter (30 / 15 min) **only** when trusted IP present |
| TRUST_PROXY | Unchanged: IP only when `TRUST_PROXY=true` and `X-Forwarded-For` present |
| Missing IP | Skip IP bucket; email + DB account lockout remain |
| DB failure | Fall back to in-memory + warn log (availability); lockout still durable |
| AI limits | Already DB-backed via `ai_usage_logs` — unchanged |
| Concurrent sessions | **Not** implemented (out of scope) |
| Migration | Included in Wave B additive migration |

**Implemented and verified** with cross-instance durable checks.

---

## 7. B5 — Attachment storage orphan handling

**Implemented and verified.**

- Ticket + KB upload: disk `put` then DB create; on DB failure → `storage.remove` (compensating).
- KB delete: DB delete first, then disk remove.
- New `deleteTicketAttachment` (same order).
- `reportAttachmentOrphans()` — **dry-run only**; never deletes in bulk.
- Path containment via existing `isPathInsideRoot` / storage keys.
- **No bulk orphan cleanup executed** (would need separate approval).

Parent ticket/article hard-delete still cascades DB rows without automatic disk sweep; orphans are detectable via dry-run report.

---

## 8. B6 — Regression results

| Command | Result |
| --- | --- |
| `npm test` | **Pass** — 17 files, **106** tests |
| `npm run typecheck` | **Pass** |
| `npm run lint` | **Pass** |
| `npx prisma validate` | **Pass** |
| `npx prisma migrate status` (`helpdesk` + `helpdesk_test`) | **Up to date** (9 migrations) |

Suites exercised include auth/session, RBAC, tickets, attachments, KB, AI kill-switch/RAG, AI-to-Ticket idempotency, Wave A/A.1, and Wave B.

---

## 9. Files changed (selected)

**Added:** `knowledge-index-lifecycle.ts`, `durable-rate-limit.ts`, `security-headers.ts`, `orphan-report.ts`, migration `20261130160000_phase3f2_wave_b_hardening`, Wave B tests, this report.

**Modified:** ticket/KB download routes, download-filename helper, knowledge-article-service, attachment services, auth-service, next.config.ts, schema, helpers truncate list, `.env.example`.

---

## 10. Database and migration impact

| Item | Detail |
| --- | --- |
| Migration | `20261130160000_phase3f2_wave_b_hardening` (additive) |
| Applied | `helpdesk`, `helpdesk_test` |
| Data | No resets; no historical row deletes; no bulk file deletes |
| New tables/columns | `rate_limit_buckets`; article retrieval index status fields |

---

## 11. Security improvements

1. Consistent safe Content-Disposition on all attachment downloads.  
2. Observable, retryable RAG indexing without hiding failures.  
3. CSP Report-Only baseline + opt-in HSTS for HTTPS production.  
4. Login rate limits survive process restart / multi-instance via PostgreSQL.  
5. Compensating disk cleanup on failed attachment DB inserts; dry-run orphan visibility.

---

## 12. Remaining limitations / residual risks

1. CSP still allows `'unsafe-inline'` / `'unsafe-eval'` for Next compatibility — enforce mode deferred.  
2. HSTS not on by default — requires `ENABLE_HSTS=true` in HTTPS production.  
3. Durable limiter uses transactional read-modify-write (small race under extreme concurrency).  
4. Orphan **bulk delete** not implemented (approval required).  
5. Ticket parent CASCADE does not auto-remove disk files.  
6. Browser CSP violation crawl not run in this wave.  
7. Concurrent-session revoke on login still out of scope.

---

## 13. Work not completed / blocked

| Item | Status |
| --- | --- |
| Wave C / D / E | Not started |
| Bulk orphan file deletion | Blocked pending approval |
| CSP enforce mode | Not started (Report-Only only) |
| AUTH-04 concurrent session revoke | Not authorised in Wave B |

---

## 14–15. Explicit confirmations

- **Wave C, D and E were not started.**  
- **External AI remains disabled**; no provider HTTP calls were made.

Awaiting project-owner review before any further wave.
