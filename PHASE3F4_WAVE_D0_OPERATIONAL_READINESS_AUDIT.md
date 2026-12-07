# Phase 3F.4 Wave D.0 – Full Operational Readiness & Observability Audit

**Project:** AI IT Helpdesk  
**Phase:** 3F.4  
**Wave:** D.0  
**Authorisation:** Read-only audit covering D1–D6  
**Project Owner Approval:** Granted  
**Execution Mode:** STRICT READ-ONLY  
**Report date:** 2 December 2026  
**Auditor:** Cursor Agent (Auto)

**Wave D.1 and later waves were not started.**  
**No remediation was implemented.**  
**External AI was not invoked. No organisational data was sent to external services.**  
**The project owner retains full authority over all subsequent development decisions.**

This report does **not** declare operational readiness approved. It is an assessment only.

---

## 1. Executive summary

The application has solid **application-layer security controls** from Phases 1–3F.3 (RBAC, durable login rate limits, attachment cleanup *queue*, KB retrieval index status, AI kill-switch, audit logging). It is **not yet operationally ready** for sustained production use without addressing gaps in **backup/disaster recovery**, **background job execution**, **cross-request observability**, and **browser-level E2E verification**.

| Workstream | Verdict | Headline |
| --- | --- | --- |
| D1 Observability & logging | **PARTIAL** | Structured console logger + audit + AI request IDs exist; no HTTP/Server Action correlation; no retention/rotation; permission denials not systematically logged |
| D2 Background jobs & attachment cleanup | **PARTIAL** | Durable `attachment_cleanup_jobs` + purge/retry APIs exist; **no scheduled worker**; no admin UI; jobs will sit forever unless manually invoked |
| D3 KB index reliability | **MOSTLY IMPLEMENTED** | Publish/archive/restore lifecycle + status fields + retry service + published-only RAG; no UI for retry; concurrent index races unguarded; `INDEXED` can mean chunks without embeddings |
| D4 Rate limiting & resilience | **PARTIAL** | Login email/IP durable limiter (atomic PG upsert) + AI hourly limiter; ticket/AI-to-ticket submission not rate-limited; login fails open to per-process memory on DB outage; no connection-pool/query timeout config |
| D5 Backup & disaster recovery | **MISSING** | One-line attachment backup note in `ADMIN_GUIDE.md`; no scripts, schedule, encryption, verification, restore runbook, or evidence of a test restore |
| D6 E2E & operational readiness | **PARTIAL** | Strong Vitest service suite on `helpdesk_test` (~20 files); **no Playwright/browser E2E**; UI/a11y not systematically tested |

**Overall operational readiness:** **NOT READY** for unattended production operation. Suitable for controlled staging / limited pilot only if operators accept manual DB+filesystem backup responsibility and monitor jobs/indexes by hand.

**Recommended first implementation wave:** **Wave D.1 – Observability and background jobs**, with a **parallel or immediately following minimal backup runbook** elevated because D5 findings are **CRITICAL**.

---

## 2. Audit scope and methodology

### Scope

| ID | Workstream | Covered |
| --- | --- | --- |
| D1 | System Observability & Logging | Yes |
| D2 | Background Jobs & Attachment Cleanup | Yes |
| D3 | Knowledge Base Index Reliability | Yes |
| D4 | Rate Limiting & Resilience | Yes |
| D5 | Backup & Disaster Recovery | Yes |
| D6 | End-to-End Testing & Operational Readiness | Yes |

### Methodology

| Method | Used |
| --- | --- |
| Static source review | Yes – `src/`, `prisma/`, `tests/`, docs |
| Schema / migration inspection | Yes |
| Dependency / `package.json` inspection | Yes (read-only) |
| Existing documentation review | Yes – ADMIN/DEPLOYMENT/TESTING guides, Phase 3F reports |
| Read-only database metadata | Yes – `BEGIN READ ONLY` aggregates on `helpdesk` only |
| Test execution | **Not run** (shared DB / fixture mutation risk avoided) |
| Backup / restore | **Not initiated** |
| Background jobs / KB reindex | **Not executed** |
| Browser mutation | **Not performed** |
| External AI calls | **Not performed** |

### Role keys (source of truth)

From `ROLE_TEMPLATES` in `src/server/access/catalog.ts`:

1. `SYSTEM_ADMIN`
2. `IT_MANAGER`
3. `TECHNICIAN` *(display name “IT Technician”; not `IT_TECHNICIAN`)*
4. `EMPLOYEE`
5. `DEPARTMENT_HEAD`

---

## 3. Read-only compliance declaration

During this audit the agent:

- Did **not** modify application source, configuration, environment, package manifests, or Prisma schema/migrations.
- Did **not** insert, update, or delete application database records.
- Did **not** grant/revoke permissions or change user-role assignments.
- Did **not** upload, download, or delete attachments; did not run cleanup or index jobs.
- Did **not** initiate backup or restore; did not deploy; did not start Wave D.1+.
- Used a temporary script under the OS temp directory (outside the repo) for SELECT-only metadata, then removed it.
- Created **only** this report file: `PHASE3F4_WAVE_D0_OPERATIONAL_READINESS_AUDIT.md`.

Credentials, session tokens, and personal data are **not** reproduced in this report. Database observations list **counts and statuses only**.

---

## 4. Existing system architecture summary

```mermaid
flowchart LR
  UI[App Router UI] --> SA[Server Actions]
  SA --> RBAC[Permission guards]
  RBAC --> SVC[Services]
  SVC --> PRISMA[Prisma 7]
  PRISMA --> PG[(PostgreSQL)]
  SVC --> STORE[.data/attachments]
  SVC --> AUDIT[audit_logs]
  SVC --> AI[AI / RAG services]
  AI --> USAGE[ai_usage_logs]
  AI --> CHUNKS[document_chunks / embeddings]
```

**Verified stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Prisma 7 + `@prisma/adapter-pg`, PostgreSQL, Zod, bcryptjs, Vitest.

**Not present:** Redis/queue product, cron worker process, Playwright, backup tooling, centralized log shipper.

---

## 5. D1 – System Observability & Logging

### 5.1 Existing logging architecture

| Layer | Implementation | Evidence |
| --- | --- | --- |
| Structured console logger | `logger.info/warn/error` → JSON lines to stdout/stderr | `src/server/logger.ts` |
| Secret key redaction (objects) | `redact()` strips known secret field names | `src/server/redact.ts` |
| Audit trail | `writeAudit()` → `audit_logs` with redacted metadata | `src/server/audit.ts` |
| Server Action errors | `toActionState()` logs unhandled errors generically | `src/server/actions/state.ts` |
| AI request IDs | `newAiRequestId()` / `recordAiUsage()` | `src/server/ai/usage.ts`, orchestration/retrieval/indexing services |
| Outbound content redaction | `minimisePersonalInformation()` for AI/ticket summary | `src/server/ai/prepare-content.ts` |
| Rate-limit DB fallback warn | `rate_limit.db_fallback` | `src/server/auth/durable-rate-limit.ts` |
| Attachment cleanup warn | `attachment.cleanup_queued` | `src/server/storage/attachment-cleanup.ts` |
| KB index failure | `knowledge_article.index_failed` / `index_remove_failed` + audit actions | `src/server/services/knowledge-index-lifecycle.ts` |

**Centralisation:** Lightweight shared `logger` helper; call sites remain distributed. Audit logging is the durable operational record for security-relevant actions. Application logs are **process console only** (no log aggregation module in-repo).

### 5.2 Request correlation

| Capability | Status |
| --- | --- |
| Unique HTTP / Server Action request ID | **Missing** |
| Correlation ID propagation across layers | **Missing** (except AI `requestId` within AI flows) |
| Link user action ↔ audit row via request ID | **Missing** (audit has actor/entity/time, not request ID) |
| Async job ↔ originating operation correlation | **Partial** – cleanup jobs store `parentType`/`parentId`; no originating request ID |
| Admin can trace one failed request end-to-end | **No** for general ticket/auth paths; **partial** for AI via `ai_usage_logs.requestId` |

### 5.3 Security and privacy

| Risk | Assessment |
| --- | --- |
| Passwords / API keys in structured logger fields | Mitigated when callers use `redact` / avoid logging secrets; **logger itself does not auto-redact** free-form strings |
| Audit metadata secrets | `writeAudit` applies `redact()` |
| Email in audit on unknown login | `auth.login.failure` metadata may include email (`auth-service.ts`) – PII in durable audit |
| Ticket bodies / internal notes / AI chat in console logs | Not systematically logged; AI usage metadata is redacted; risk rises if future `logger.*` dumps payloads |
| Attachment filenames/contents | Cleanup logs `storageKey` (path-like), not file bytes |
| Log retention / rotation / access control | **Not implemented** in application (depends entirely on host/process manager) |

### 5.4 Operational visibility

| Event | Detectable today? |
| --- | --- |
| Authentication failures | Yes – audit + lockout |
| Permission denied | **Weak** – throws `ForbiddenError`; not a dedicated audit/logger pattern |
| Ticket create/update failures | Partial – action state + unhandled logger |
| Attachment upload/download failures | Partial – service errors; cleanup queue on purge remove failure |
| KB indexing failures | Yes – status fields + audit + logger |
| AI orchestration failures | Yes – `ai_usage_logs` outcomes |
| Database connection failures | Indirect – unhandled errors / Prisma throws; no health endpoint observed |
| Background job failures | Table status `FAILED` **if** retry path runs; no worker → silent backlog |
| Rate-limit events | Login returns friendly message; AI records `rate_limited`; DB fallback warns |

### 5.5 D1 required output

1. **Architecture:** Console JSON logger + durable audit + AI usage logs; distributed call sites.  
2. **Key files:** `logger.ts`, `redact.ts`, `audit.ts`, `actions/state.ts`, `ai/usage.ts`, `auth/durable-rate-limit.ts`, `knowledge-index-lifecycle.ts`, `attachment-cleanup.ts`.  
3. **Implemented:** Structured logs, audit trail, AI request IDs, selected operational warn/error events.  
4. **Missing:** Request/correlation IDs, log shipping/retention, permission-denied telemetry, job/health dashboards.  
5. **Privacy risks:** Email in auth failure audit; free-form logger strings not auto-redacted; no retention policy.  
6. **Improvements:** Middleware/action correlation ID; redact emails in audit or hash; structured security event taxonomy; host-level log rotation.  
7. **Priority:** **HIGH** for correlation + security-event completeness; **MEDIUM** for retention/shipping.

---

## 6. D2 – Background Jobs & Attachment Cleanup

### 6.1 Actual job architecture

**Schema** (`AttachmentCleanupStatus` / `AttachmentCleanupJob` in `prisma/schema.prisma`):

| Field | Purpose |
| --- | --- |
| `status` | `PENDING` \| `DONE` \| `FAILED` (**no `PROCESSING` / `COMPLETED`**) |
| `attempts` | Incremented on retry |
| `lastError` | Truncated error string |
| `storageKey`, `parentType`, `parentId` | Target + origin |
| `completedAt` | Set on `DONE` |

**Creation path:** `cleanupUnreferencedStorageKeys()` attempts immediate `storage.remove`; on failure enqueues `PENDING` via `enqueueCleanupJob()`.

**Retry path:** `retryAttachmentCleanupJobs(limit)` loads `PENDING`/`FAILED`, skips still-referenced keys (marks `DONE`), else removes and marks `DONE`/`FAILED`.

**Purge helpers:** `purgeTicketWithAttachments`, `purgeKnowledgeArticleWithAttachments` (SYSTEM_ADMIN only).

**Orphan report:** `reportAttachmentOrphans()` – dry-run only (`src/server/storage/orphan-report.ts`).

### 6.2 Job lifecycle (Mermaid)

```mermaid
stateDiagram-v2
  [*] --> ImmediateRemove: purge / cleanupUnreferenced
  ImmediateRemove --> [*]: removed
  ImmediateRemove --> PENDING: filesystem remove failed
  PENDING --> DONE: retry removes or still referenced
  PENDING --> FAILED: retry remove failed
  FAILED --> DONE: later retry succeeds / referenced
  FAILED --> FAILED: retry fails again
  note right of PENDING: No PROCESSING state\nNo scheduled worker
```

### 6.3 Worker availability

| Mechanism | Present? |
| --- | --- |
| Scheduled worker / cron / external scheduler | **No** |
| Queue polling process | **No** |
| Atomic claim / `PROCESSING` / worker lock | **No** |
| Backoff / max retries / dead-letter | **No** (unlimited FAILED retries if manually called) |
| Stale PROCESSING recovery | N/A (no PROCESSING) |

**Conclusion:** Durable job **storage** exists. Jobs are **not** automatically processed. Confirmed by prior report (`PHASE3F2_WAVE_B1_RESIDUAL_HARDENING_REPORT.md` §7) and current code (no cron references under `src/`).

### 6.4 Attachment integrity

| Topic | Assessment |
| --- | --- |
| Ticket / KB attachment storage | Local private root under `.data/attachments` (`ADMIN_GUIDE.md`, `local-private` helpers) |
| Parent delete vs files | Soft-delete does not remove files; hard purge deletes DB row then cleans files |
| Cascade | DB CASCADE removes attachment rows; physical files depend on cleanup path |
| Orphans | Possible if remove fails and retry never runs; pre-existing orphans report-only |
| Duplicate storage keys | Skip-if-referenced guard before delete |

### 6.5 Administrative visibility

| Capability | Status |
| --- | --- |
| View pending/failed jobs in UI | **Missing** |
| Safe error display | Data in DB (`lastError`); no admin surface |
| Retry from UI | **Missing** (service function only; no Server Action found) |
| Backlog monitoring | Manual SQL only |

### 6.6 Read-only DB observation (`helpdesk`)

| Metric | Value |
| --- | --- |
| `attachment_cleanup_jobs` total | **0** |
| By status | *(empty)* |

*(No backlog currently; architecture gap remains.)*

### 6.7 Failure scenarios

1. Purge succeeds in DB; filesystem remove fails → `PENDING` forever without worker.  
2. Disk full / permission error on retry → `FAILED`; same.  
3. Concurrent manual retries without claim → duplicate remove attempts (mostly idempotent).  
4. Operators unaware of orphans → backup/restore inconsistency (ties to D5).

### 6.8 Recommendations

- Add a **secure, SYSTEM_ADMIN-gated** scheduled runner (Next.js route with shared secret **or** `node` CLI invoked by OS task scheduler) calling `retryAttachmentCleanupJobs`.  
- Introduce optional `PROCESSING` + claim token if multi-instance.  
- Cap attempts; expose read-only admin backlog view.  
- Keep orphan bulk delete approval-gated.

**Priority:** **HIGH**.

---

## 7. D3 – Knowledge Base Index Reliability

### 7.1 Actual KB indexing architecture

```mermaid
flowchart TD
  Publish[publishKnowledgeArticle] --> IndexSafe[indexPublishedArticleSafely]
  IndexSafe --> PENDING[retrieval_index_status=PENDING]
  PENDING --> Reindex[reindexPublishedArticle]
  Reindex --> INDEXED[INDEXED]
  Reindex --> FAILED[FAILED + error]
  Archive[archive/restore] --> RemoveSafe[removeArticleIndexSafely]
  RemoveSafe --> REMOVED[REMOVED]
  RemoveSafe --> FAILED
  Retry[retryKnowledgeArticleIndexing] --> IndexSafe
  RAG[retrieveKnowledgeForRag] --> PubOnly[PUBLISHED ids only + isActive chunks]
```

**Status enum:** `NONE` | `PENDING` | `INDEXED` | `FAILED` | `REMOVED`  
**Fields:** `retrieval_index_status`, `retrieval_indexed_at`, `retrieval_index_error`  
**Core modules:** `knowledge-index-lifecycle.ts`, `ai-indexing-service.ts`, `ai-retrieval-service.ts`, hooks in `knowledge-article-service.ts`.

**RAG v1:** Article text fields chunked; **attachments never indexed** (`ai-indexing-service.ts` comment + implementation).

### 7.2 Lifecycle coverage matrix

| Event | Index behaviour | Verified |
| --- | --- | --- |
| Create draft | No index (`NONE`) | Static |
| Update (non-published) | No reindex; published/archived edits blocked | `updateKnowledgeArticle` |
| Submit / approve | No index until publish | Static |
| Publish | `indexPublishedArticleSafely` after commit | Verified |
| Archive | `removeArticleIndexSafely` | Verified |
| Restore → draft | Index removed | Verified |
| Hard purge | Chunks/embeddings deleted then article deleted | `purgeKnowledgeArticleWithAttachments` |
| Retry | Service `retryKnowledgeArticleIndexing` (permission `knowledge.publish`) | Verified service; **no App Router action/UI** |

### 7.3 Failure and recovery

| Topic | Status |
| --- | --- |
| Failures recorded | Yes – status `FAILED` + short error + audit + logger |
| Retry | Idempotent reindex path (delete chunks then recreate) |
| Duplicate chunks | Mitigated by delete-before-create in transaction |
| Partial indexing | Chunks can exist with `embedded: false` when provider unavailable; still marked **INDEXED** |
| Concurrent indexing | No row lock / version guard observed |
| Stale chunks after archive failure | Possible if remove fails (`FAILED`) while article archived – retrieval still filters `PUBLISHED` |

### 7.4 RAG security

| Control | Status |
| --- | --- |
| Published-only retrieval | **Yes** – `status: "PUBLISHED"` + `deletedAt: null` |
| Archived / draft excluded | **Yes** |
| Attachment content in RAG | **Excluded** by design |
| Department/tenant scoping in retrieval | **Not observed** – published KB appears globally to `ai.use` holders |
| PII minimisation on query/excerpts | `minimisePersonalInformation` |

### 7.5 Search / AI consistency

- Re-publish path required to refresh published content (cannot edit while published) → reduces stale published text risk.  
- `INDEXED` ≠ embeddings present → vector retrieval may return empty while status looks healthy.  
- AI Assistant does **not** surface `retrieval_index_status` failure to end users as a distinct “index broken” state (empty context vs failure not clearly distinguished in product UX from static review).  
- Failed reindex identifiable via DB fields + audit (operators), not end-user UI.

### 7.6 Read-only DB observation

| `retrieval_index_status` | Count (non-deleted articles) |
| --- | --- |
| `NONE` | 1 |

### 7.7 Recommendations

- Admin UI for index status + retry.  
- Distinguish `INDEXED_TEXT_ONLY` vs fully embedded, or keep `PENDING` until embeddings succeed when embeddings are required.  
- Optional advisory lock around reindex.  
- Document empty-RAG vs index-failure operator playbook.

**Priority:** **MEDIUM** (security posture for published-only is strong; ops UX and embedding honesty are gaps).

---

## 8. D4 – Rate Limiting & Resilience

### 8.1 Rate-limit coverage matrix

| Operation | Limiter | Store | Configurable? |
| --- | --- | --- | --- |
| Login by email | `DurableFixedWindowLimiter(10 / 15m)` | PostgreSQL upsert + memory fallback | Code constants |
| Login by IP | `DurableFixedWindowLimiter(30 / 15m)` only if trusted IP | Same | Code + `TRUST_PROXY` |
| Account lockout | DB `failedLoginAttempts` / `lockedUntil` | PostgreSQL | Settings service |
| AI chat / retrieve / related | `assertAiRateLimit` via `ai_usage_logs` count | PostgreSQL count | `maxRequestsPerUserPerHour` in AI config |
| Ticket submission | **Not rate-limited** | — | — |
| AI-to-ticket prepare/confirm | **Not rate-limited** beyond AI usage if chat counted | — | — |
| Attachment upload | Size/type validation only | — | — |
| Password reset / other | Not assessed as present beyond auth flows | — | — |

**Atomicity (login):** `INSERT ... ON CONFLICT DO UPDATE` returning count – concurrent-safe for shared DB.  
**AI limiter:** read-count-then-act – **TOCTOU** under concurrency (can exceed limit slightly).  
**Bucket cleanup:** expired rows are reused on next hit for same key; **no sweeper** → unique keys can accumulate.  
**Multi-instance:** login DB path shared; memory fallback is **per process**.

### 8.2 Database outage behaviour

| Subsystem | Behaviour (static assessment; outage not simulated) |
| --- | --- |
| Login rate limit | **Fails open to in-memory** + `rate_limit.db_fallback` warn |
| Account lockout / session create | Requires DB – login fails closed if user lookup/update fails |
| AI rate limit | Prisma `count` failure propagates → operation errors (effectively fail closed for AI path) |
| General app | Prisma client has no custom pool timeouts in `src/server/db.ts` |

### 8.3 Application resilience weaknesses

- No explicit Prisma/pg pool size, connection timeout, or statement timeout configuration.  
- AI provider timeouts exist (`requestTimeoutMs`, embed `30_000`).  
- No Server Action-wide timeout policy beyond platform defaults.  
- AI-to-ticket uses claim pattern for concurrency (`ai-ticket-service.ts`) – positive idempotency signal.  
- Retry storms: no aggressive client auto-retry layer observed; AI unavailable returns typed errors.

### 8.4 Authentication / session findings

| Topic | Finding |
| --- | --- |
| Session expiry | `sessionHours` from security settings |
| Revocation | Logout / `revokeUserSessions` / password change paths |
| Cookie | `httpOnly`, `sameSite: lax`, `secure` when `NODE_ENV=production` |
| Concurrent sessions | New login does not revoke other active sessions (only cleans expired/revoked); separate revoke helpers exist |
| Trusted proxy | IP rate limit only when `TRUST_PROXY=true` and forwarded IP present |
| Docs drift | `DEPLOYMENT_GUIDE.md` still says *“One Node process holds the in-memory sign-in limiter”* – **outdated** vs durable limiter |

### 8.5 Security implications

- Login protection remains meaningful via email limiter + lockout even without IP.  
- Multi-instance + DB outage → memory fallback **weakens** cluster-wide login throttling until DB returns.  
- Unbounded `rate_limit_buckets` growth is a long-term availability concern under key cardinality attacks (emails).  
- Missing ticket submission rate limits enable abuse/spam (integrity/availability), mitigated partly by auth.

### 8.6 Recommendations

- Document fail-open policy; consider fail-closed for login when DB down if product accepts total login outage.  
- Periodic delete of expired buckets.  
- Rate-limit ticket create and AI-ticket confirm lightly per user.  
- Make AI limit check atomic (upsert counter or transactional lock).  
- Update `DEPLOYMENT_GUIDE.md`.  
- Configure pg pool / timeouts explicitly.

**Priority:** **HIGH** (outage/fallback + missing ticket limits); bucket growth **MEDIUM**.

---

## 9. D5 – Backup & Disaster Recovery

### 9.1 Existing backup architecture

| Element | Evidence |
| --- | --- |
| Backup scripts | **None** found (`*backup*` glob empty) |
| PostgreSQL dump automation | **None** |
| Schedule / retention / encryption / notifications | **None** |
| Attachment guidance | Single sentence in `ADMIN_GUIDE.md`: back up `.data/attachments` with the database |
| Compose volume | `DEPLOYMENT_GUIDE.md` mentions named volume `helpdesk-pg` – not a backup procedure |
| Secrets recovery | Not documented beyond “do not commit `.env`” |

### 9.2 Backup coverage matrix

| Asset | Backed up by automation? | Notes |
| --- | --- | --- |
| PostgreSQL data | **No** | Manual operator responsibility only |
| Ticket attachments | **No** | Local `.data/attachments` |
| KB attachments | **No** | Same root |
| Document chunks / embeddings | Via DB only if DB backed up | — |
| Audit / AI usage logs | Via DB only if DB backed up | — |
| `.env` / secrets | **No** procedure | Critical for restore |
| Consistency DB ↔ files | **Unaddressed** | Orphan/missing file risk after partial restore |

### 9.3 Restore readiness

| Evidence of | Status |
| --- | --- |
| Successful test restore | **Not found** |
| Isolated restore environment | **Not found** |
| Integrity verification checklist | **Not found** |
| Auth / ticket / KB post-restore checks | **Not found** |

### 9.4 RPO / RTO status

**Cannot be validated.** No measured backup frequency or restore duration exists in-repo.

**Recommended targets (not established capabilities):**

| Metric | Preliminary recommendation |
| --- | --- |
| RPO | ≤ 24 hours for pilot; ≤ 1 hour if production tickets are business-critical |
| RTO | ≤ 4 hours for pilot with documented manual restore |

### 9.5 Major disaster recovery risks

1. **CRITICAL** – Disk/volume loss destroys DB and/or attachments with no proven recovery path.  
2. **HIGH** – Restoring DB without matching attachment tree yields broken downloads.  
3. **HIGH** – Secret/`ADMIN_PASSWORD`/AI key recovery undocumented.  
4. **MEDIUM** – Unprocessed cleanup jobs / orphans complicate “known good” filesystem state.

### 9.6 Recommended backup and recovery procedure (future – do not execute in D.0)

1. Nightly `pg_dump` (custom format) to access-controlled storage; retain N days.  
2. Synchronise `.data/attachments` with the same snapshot window (filesystem freeze or pre-dump quiesce).  
3. Encrypt backups at rest; restrict ACL to administrators.  
4. Store offline copy of secrets separately (password manager / sealed store).  
5. Monthly restore into isolated database + empty attachment dir; run validation checklist.  
6. Alert on backup job failure (scheduler email/log).

### 9.7 Safe future restore-test plan

1. Provision isolated PostgreSQL database (not `helpdesk` / not production).  
2. Restore latest dump; point a staging app at it with disposable secrets.  
3. Copy attachment backup into a staging `.data/attachments`.  
4. Validate: admin login, open sample ticket + attachment, open published KB article, AI mock mode chat, audit log readable.  
5. Compare `reportAttachmentOrphans()` missing/orphan counts (read-only).  
6. Destroy staging artifacts. **Never** overwrite production during drill.

**Priority:** **CRITICAL**.

---

## 10. D6 – End-to-End Testing & Operational Readiness

### 10.1 Existing testing architecture

| Item | Detail |
| --- | --- |
| Runner | Vitest (`vitest.config.ts`) |
| DB | Forced `postgresql://…/helpdesk_test` |
| Prep | `scripts/prepare-test-db.mjs` via `npm test` |
| Style | Service/integration tests against real test DB; mocks for AI providers where needed |
| Browser automation | **None** (no Playwright/Cypress dependency) |
| External AI | Mock / disabled paths in suite design |

**Test files (20):**  
`auth`, `authorization`, `administration`, `rules`, `phase2a-tickets`, `phase2c-workflow`, `phase2d-attachments`, `phase3a-knowledge`, `phase3b-knowledge-ui`, `phase3b1-security`, `phase3c-ai-rag`, `phase3d-ai-assistant`, `phase3e-ai-ticket`, `phase3f2-wave-a`, `phase3f2-wave-a1-verification`, `phase3f2-wave-b`, `phase3f2-wave-b1-residual`, `phase3f2-wave-b1-content-disposition`, `phase3f3-wave-c`, `phase3f3-wave-c1-residual`.

**Evidence class:** Prior reports cite full Vitest green (e.g. Wave C.1 **143/143**). **This audit did not re-execute tests.**

### 10.2 Test coverage matrix (summary)

| Area | Coverage quality |
| --- | --- |
| Auth / sessions / lockout | Strong (service) |
| RBAC / five roles | Strong in authorization + feature suites |
| Tickets / workflow / attachments | Strong |
| KB lifecycle / security | Strong |
| AI RAG / assistant / AI-to-ticket | Strong with mocks |
| Phase 3F hardening | Strong unit/service |
| Attachment cleanup retry | Covered in `phase3f2-wave-b1-residual.test.ts` |
| Rate-limit durable path | Covered in residual tests |
| Browser E2E | **Absent** |
| Backup restore | **Absent** |
| Background worker | **N/A** (worker absent) |

### 10.3 Browser E2E readiness

Cannot currently automate login→ticket→KB→AI→confirm flows in a real browser from this repo. Mobile responsiveness, keyboard navigation, and visual empty/loading states lack automated coverage.

### 10.4 Five-role coverage

Service tests instantiate actors across `SYSTEM_ADMIN`, `IT_MANAGER`, `TECHNICIAN`, `EMPLOYEE`, `DEPARTMENT_HEAD` with permitted and denied cases (authorization, tickets, KB, AI ownership). **Gap:** UI-level permission affordances and navigation visibility are not browser-verified.

### 10.5 Regression risks

| Critical path | Automated protection |
| --- | --- |
| Phase 1 auth | Yes (Vitest) |
| Phase 2 tickets | Yes |
| Phase 3 KB / AI / AI-to-ticket | Yes |
| Phase 3F security | Yes |
| Ops: cleanup worker, backup, correlation IDs | **No** |
| Real provider AI | Out of scope while external AI disabled |

### 10.6 UI and usability (static)

- App uses App Router layouts and responsive Tailwind utility patterns in pages; **no dedicated a11y test suite**.  
- Error surfaces via `ActionState` messages – generally safe/generic for unhandled errors.  
- Admin operational screens for jobs/index health **missing** (usability gap for operators).

### 10.7 Recommended E2E strategy

1. Add Playwright against local app + `helpdesk_test` (or dedicated `helpdesk_e2e`).  
2. Smoke: login/logout, create ticket, attachment upload, KB publish (manager), AI mock chat, AI-to-ticket confirm, permission denied page.  
3. One happy path per role + denial checks for EMPLOYEE on admin routes.  
4. Keep Vitest as fast gate; E2E on pre-release.  
5. Never point E2E at production DB.

**Priority:** **HIGH** for production confidence; **MEDIUM** if remaining in closed pilot with manual QA.

---

## 11. Cross-workstream dependencies

```mermaid
flowchart TB
  D1[D1 Logging / correlation] --> D2[D2 Job worker]
  D1 --> D3[D3 Index ops]
  D2 --> D5[D5 Backup consistency]
  D3 --> AIQ[AI answer quality]
  D4[D4 Rate limits] --> D6[D6 E2E timing]
  D5 --> Ready[Operational readiness]
  D6 --> Ready
  D1 --> Ready
```

| Interaction | Implication |
| --- | --- |
| D1 → D2 | Worker needs structured logs + metrics to prove cleanup health |
| D2 → D5 | Unprocessed PENDING jobs / orphans make filesystem backups incomplete vs DB |
| D3 → AI quality | Failed/partial indexes silently degrade RAG |
| D4 → D6 | Durable limits + lockout can flake E2E unless limiters reset in test setup |
| D5 → DR | Without restore drills, all other hardening is moot after disk loss |
| D6 → prior phases | Vitest protects services; UI regressions can still ship |

**Architectural preference:** Prefer PostgreSQL + OS scheduler + existing Next.js services over new paid queue/SaaS products unless scale demands it.

---

## 12. Consolidated risk register

| ID | WS | Severity | Description | Evidence | Affected modules | Operational impact | Security impact | Likelihood | Remediation | Dependencies | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D0-01 | D5 | **CRITICAL** | No automated backup, retention, encryption, or restore procedure | No backup scripts; ADMIN_GUIDE one-liner only | Ops docs, `.data/attachments`, PostgreSQL | Total data loss possible | Confidentiality of backups N/A (none exist) | High if ops continues without manual discipline | Implement dump+file sync, ACL, restore drill | Owner ops approval | D.1/D.3 |
| D0-02 | D5 | **CRITICAL** | No evidence of successful restore test | Docs / repo search | DR process | Unproven RTO/RPO | Integrity unknown after incident | Certain (gap) | Isolated restore drill checklist | D0-01 | D.3 |
| D0-03 | D2 | **HIGH** | Cleanup jobs never auto-processed | No cron/worker; B1 residual report | `attachment-cleanup.ts` | Orphan files accumulate after failed removes | Residual sensitive files on disk | Medium | Scheduled `retryAttachmentCleanupJobs` | D1 logging | D.1 |
| D0-04 | D1 | **HIGH** | No request/correlation ID across Server Actions / HTTP | No middleware ID; AI-only requestId | `logger.ts`, actions | Hard incident investigation | Delayed detection | High | Propagate `x-request-id` / action ID into logs+audit | — | D.1 |
| D0-05 | D6 | **HIGH** | No browser E2E | No Playwright; TESTING_GUIDE Vitest-only | `tests/`, UI | UI/RBAC regressions undetected | Authz UI gaps | Medium | Playwright smoke suite | Test DB | D.4 |
| D0-06 | D4 | **HIGH** | Login rate limit fails open to per-process memory on DB errors | `durable-rate-limit.ts` catch → memory | Auth | Weaker throttle during DB blips / multi-instance | Brute-force window | Low–Medium | Policy choice: fail closed or shared fallback | Monitoring | D.2 |
| D0-07 | D4 | **HIGH** | Ticket / AI-ticket confirm not rate-limited | No limiter on ticket actions | `ticket-actions`, `ai-ticket-actions` | Spam / resource abuse | Availability | Medium | Per-user durable limits | D4 infra | D.2 |
| D0-08 | D2 | **HIGH** | No admin visibility/retry UI for cleanup backlog | No actions/UI wiring | storage + app UI | Operators blind | Lingering files | Medium | Admin read + retry | D0-03 | D.1 |
| D0-09 | D3 | **MEDIUM** | `INDEXED` allowed without embeddings | `indexPublishedArticleSafely` sets INDEXED even if `embedded: false` | indexing lifecycle | False healthy signal; empty RAG | Integrity of AI answers | Medium | Split status or keep PENDING | UI | D.2 |
| D0-10 | D3 | **MEDIUM** | Index retry not exposed in UI/actions | Service only; no `src/app` references | `knowledge-article-service.ts` | Manual DB/service invocation | Stale RAG until fixed | Medium | Admin action + UI badge | D0-09 | D.2 |
| D0-11 | D1 | **MEDIUM** | Permission denials not audited/logged consistently | ForbiddenError throws without audit pattern | access guards / services | Weak abuse detection | Authz monitoring gap | Medium | Security event helper | D0-04 | D.1 |
| D0-12 | D4 | **MEDIUM** | `rate_limit_buckets` has no expiry sweeper | Schema index on `reset_at`; no delete job | durable limiter | Table growth | Mild DoS via unique keys | Low–Medium | Periodic purge | Worker | D.2 |
| D0-13 | D4 | **MEDIUM** | AI rate limit non-atomic | `assertAiRateLimit` count-then-throw | `ai/rate-limit.ts` | Burst above quota | Cost/abuse | Medium | Atomic counter | — | D.2 |
| D0-14 | D1 | **MEDIUM** | No log retention/rotation in app | Console-only logger | `logger.ts` | Disk fill / evidence loss | Forensic gap | Medium | Host logrotate + shipping | Ops | D.1 |
| D0-15 | D4 | **MEDIUM** | Deployment guide documents obsolete in-memory-only limiter | `DEPLOYMENT_GUIDE.md` line on in-memory limiter | docs | Misconfigured ops assumptions | False sense of risk | High (doc) | Update guide | — | D.1 |
| D0-16 | D3 | **MEDIUM** | No concurrent reindex protection | No lock in `reindexPublishedArticle` | indexing service | Duplicate work / transient inconsistency | Low | Advisory lock | — | D.2 |
| D0-17 | D5 | **MEDIUM** | DB↔attachment consistency not part of backup design | Architecture | storage + DB | Broken attachments after restore | Integrity | Medium | Coupled backup windows | D0-01 | D.3 |
| D0-18 | D1 | **LOW** | Auth failure audit may store email | `auth-service.ts` metadata | audit | PII retention | Privacy | High | Hash/redact email | Policy | D.1 |
| D0-19 | D6 | **LOW** | No automated a11y / responsive suite | Static only | UI | Usability defects | Inclusive access | Medium | axe + viewport checks in E2E | D0-05 | D.4 |
| D0-20 | D2 | **INFORMATIONAL** | Status names are PENDING/DONE/FAILED not PROCESSING/COMPLETED | schema enum | Prisma | Naming mismatch vs prompt assumptions | None | — | Document actual enum | — | D.1 |
| D0-21 | D4 | **INFORMATIONAL** | Role key is `TECHNICIAN` not `IT_TECHNICIAN` | `ROLE_TEMPLATES` | catalog | Docs/comms confusion | None | — | Keep using real keys | — | — |

**Related residual (from Wave C.1, not re-opened as new D0 duplicates):** Prisma-pinned `effect@3.20.0` tooling advisory – accepted deferred risk per C.1 report.

---

## 13. Prioritised remediation roadmap

Order adjusted: backup remains formally Wave D.3 content, but **minimal DR runbook must not wait** behind large feature work. Recommended sequence:

### Wave D.1 – Observability and background jobs *(start here)*

1. **Objective:** Make failures detectable and ensure attachment cleanup jobs actually run.  
2. **Scope:** Request correlation IDs; security event logging for authz denials; scheduled cleanup worker; admin backlog view; update DEPLOYMENT/ADMIN guides; optional email redaction in audit.  
3. **Modules:** `logger.ts`, actions middleware/helpers, `attachment-cleanup.ts`, new `scripts/` or secured route, admin UI.  
4. **Database:** Possibly add `PROCESSING`/claim columns (optional); no destructive data changes.  
5. **Security:** Worker auth (shared secret / SYSTEM_ADMIN only); no bulk orphan delete without approval.  
6. **Dependencies:** None blocking.  
7. **Acceptance:** Correlation ID appears in error logs; worker drains PENDING in staging; admin can list FAILED jobs; docs match durable limiter.  
8. **Testing:** Extend Vitest for claim/retry; do not hit production.  
9. **Risks:** Misconfigured public worker endpoint; over-deletion if skip-referenced regresses.

**Parallel critical track:** Draft and owner-approve a **manual backup checklist** (even before full D.3 automation).

### Wave D.2 – KB indexing reliability and resilience

1. **Objective:** Honest index status, operator retry, stronger rate-limit resilience.  
2. **Scope:** Index status UX + Server Action retry; embedding-aware status; atomic AI limiter; ticket submit limits; bucket sweeper; login fail-open policy decision; pool timeouts.  
3. **Modules:** `knowledge-index-lifecycle.ts`, `ai-rate-limit.ts`, durable limiter, ticket/AI-ticket actions, `db.ts`.  
4. **Database:** Optional status enum extension / sweeper job table – prefer additive.  
5. **Security:** Keep published-only RAG; do not broaden retrieval scopes casually.  
6. **Dependencies:** D.1 logging helpful for index failure alerts.  
7. **Acceptance:** Failed index visible + retryable in UI; load test shows login limits hold across instances when DB up; AI limit not grossly bypassable.  
8. **Testing:** Vitest lifecycle matrix + concurrency cases.  
9. **Risks:** Status enum migration complexity; false fail-closed locking out all logins.

### Wave D.3 – Backup and disaster recovery

1. **Objective:** Proven restore capability meeting agreed RPO/RTO targets.  
2. **Scope:** `pg_dump` script, attachment sync, encryption/ACL notes, restore runbook, quarterly drill record template.  
3. **Modules:** `scripts/` (new), `ADMIN_GUIDE.md`, `DEPLOYMENT_GUIDE.md`.  
4. **Database:** None (ops only).  
5. **Security:** Backup encryption; least-privilege backup credentials; never log secrets.  
6. **Dependencies:** Prefer D.1 worker so filesystem is closer to steady state.  
7. **Acceptance:** Documented successful isolated restore with checklist sign-off.  
8. **Testing:** Restore drill (non-prod).  
9. **Risks:** Incomplete attachment sync; restoring over production by mistake.

### Wave D.4 – End-to-end testing and operational acceptance

1. **Objective:** Browser-level confidence for five-role critical journeys.  
2. **Scope:** Playwright smoke; role matrix; mobile viewport checks; optional a11y smoke.  
3. **Modules:** new `e2e/`, CI wiring optional.  
4. **Database:** Dedicated e2e DB only.  
5. **Security:** No production credentials in CI; reset limiters in setup.  
6. **Dependencies:** Stable D.1–D.3 behaviours.  
7. **Acceptance:** CI or pre-release gate green for smoke paths.  
8. **Testing:** E2E themselves.  
9. **Risks:** Flaky tests; accidental mutation of shared DB if misconfigured.

---

## 14. Outstanding questions and assumptions

| Item | Type |
| --- | --- |
| Production host log rotation / SIEM already exists outside repo | Assumption – not verified |
| Actual production vs local embedded Postgres deployment target | Question for owner |
| Required RPO/RTO numbers | Owner decision |
| Whether login must fail closed when PostgreSQL is down | Product/security decision |
| Whether published KB should be department-scoped for RAG | Design question (currently global published) |
| Wave C–C.2 uncommitted working tree artefacts coexist with this audit | Observation – D.0 did not modify them |
| Full Vitest suite still green after C.2 | **Not re-verified** in D.0 (tests not run) |

---

## 15. Final operational readiness assessment

| Criterion | Result |
| --- | --- |
| Core functional features (tickets, KB, AI mock) | Implemented and largely service-tested |
| Security hardening through 3F.3 | Substantially present |
| Detect & investigate production incidents | **Insufficient** (D1) |
| Attachment cleanup durability in practice | **Insufficient** without worker (D2) |
| KB index operator tooling | **Partial** (D3) |
| Abuse resistance under load/outage | **Partial** (D4) |
| Disaster recovery | **Not ready** (D5) |
| Browser acceptance testing | **Not ready** (D6) |

**Verdict:** **NOT OPERATIONALY READY** for unattended production. Acceptable for **controlled pilot** only with: mandatory manual DB+attachment backups, named on-call owner, external AI remaining disabled unless separately approved, and acceptance that cleanup/index failures require engineer intervention.

---

## 16. Final audit verification (read-only)

| Restriction | Honoured |
| --- | --- |
| No source/config/package/Prisma mutations by this audit | Yes (report file only) |
| No DB writes / permission changes / role changes | Yes |
| No attachment / job / index / backup / restore / AI external calls | Yes |
| No Wave D.1+ started | Yes |

---

## 17. Stop condition summary for project owner

### Most important findings

1. **No backup/restore capability** – CRITICAL.  
2. **Attachment cleanup queue has no worker** – HIGH.  
3. **No request correlation for general traffic** – HIGH.  
4. **No browser E2E** – HIGH.  
5. Login limiter **fails open to memory** on DB errors; ticket flows **unthrottled** – HIGH.

### All CRITICAL and HIGH risks

- **CRITICAL:** D0-01, D0-02  
- **HIGH:** D0-03, D0-04, D0-05, D0-06, D0-07, D0-08  

### Recommended first implementation wave

**Wave D.1 – Observability and background jobs**, plus an immediate owner-approved **manual backup checklist** pending full Wave D.3 automation.

### Audit limitations

- Tests not executed in D.0.  
- DB outage / restore / worker behaviour inferred statically, not chaos-tested.  
- UI/a11y assessed statically only.  
- Counts from local `helpdesk` metadata may not reflect a separate production instance.

### Read-only confirmation

All Wave D.0 read-only restrictions were respected. **STOP.** Awaiting explicit project-owner review before any Wave D.1 work.

---

**END OF PHASE 3F.4 WAVE D.0 AUDIT REPORT**
