# Phase 3F.1 – Security & Technical Audit Report

**Project:** AI IT Helpdesk  
**Authorisation:** Phase 3E approved; Phase 3F.1 audit only  
**Mode:** READ-ONLY  
**Date:** 28 Nov 2026  
**Scope:** Phase 1, 2, 3A, 3B, 3B.1, 3C, 3D, 3E  

**Method:** Inspection of source code, Prisma schema/migrations, Server Actions, API routes, UI permission gates, configuration, and existing Vitest suites. Completion reports were used only as orientation — findings cite live implementation paths.

**Constraints observed:** No application code changes; no migrations created/applied/modified; no database reset/truncate/delete/update; no permission revocation; no external AI activation; no organisational data sent to providers; no secrets or personal data reproduced in this report.

**Phase 3F.2 was not started.**

---

## 1. Executive summary

The application has a solid service-layer security foundation for an internal helpdesk: bcrypt password hashing, hashed session tokens, httpOnly cookies, Zod allowlists, permission checks in services (not UI-only), Ticket Service as the sole ticket writer, published-only RAG retrieval, conversation ownership checks, AI external kill-switch, and strong Phase 3E idempotency tests.

**No CRITICAL confirmed vulnerabilities** were identified in the current configuration (external AI providers disabled; mutations primarily via Server Actions).

The highest confirmed issue is **session cookie clear without server-side revoke** on `GET /api/auth/session/end` (**AUTH-01**, HIGH). Material Medium findings include MIME sniff fallback trusting client types, internal-note/filename leakage via ticket activity, RBAC drift/role-key shortcuts, missing CSP/HSTS, attachment disk orphans, incomplete PII minimisation on chat/ticket paths (latent until external AI is enabled), and uneven concurrency/negative test coverage outside Phase 3E.

**Overall technical risk (current go-live posture with mock AI only):** **Medium** — suitable for continued controlled internal use after High/priority Medium remediations in Phase 3F.2. **Not** ready to enable external AI providers without addressing AI PII/prompt-injection items.

---

## 2. Audit scope and methodology

| Area | Primary artefacts inspected |
| --- | --- |
| Architecture | App Router pages/layouts, `src/server/actions/*`, `src/app/api/*`, `server-only` services, `next.config.ts`, `package.json` |
| Auth / session | `auth-service`, `cookie`, `tokens`, `password`, `rate-limit`, `current-user`, session end route |
| RBAC | `access/catalog`, `guards`, `scope`, `sync`, ticket/knowledge/AI access helpers, navigation |
| Tickets | `ticket-service`, `ticket-workflow-service`, `attachment-service`, workflow matrix, pages |
| Knowledge | article/category/tag/attachment services, workflow, retrieval access, Phase 3B.1 controls |
| AI / RAG / Assistant / 3E | providers, external-guard, orchestration, retrieval, indexing, conversations, ai-ticket-service |
| Database | `prisma/schema.prisma`, all migrations under `prisma/migrations/` |
| Tests | `tests/*.test.ts` (13 suites, 74 tests at last green run) |
| Dependencies | `npm audit --omit=dev` (read-only) |

Classification: **Confirmed** = evidence in code path; **Potential** = risk if conditions change or under race; **Could not verify** = requires runtime/manual environment proof.

---

## 3. Architecture review

### Pattern

- Thin Server Actions → Zod validators → `server-only` services → Prisma.
- Almost all mutations are Server Actions; only three API routes exist (two authenticated attachment downloads; one session cookie clear).
- Client components import actions/state helpers only; no API keys or password hashes observed in `"use client"` trees.
- Domain services consistently use `import "server-only"`.

### Inconsistencies / maintainability

| ID | Severity | Status | Summary |
| --- | --- | --- | --- |
| ARCH-01 | MEDIUM | Confirmed | Observability limited to console JSON logger + audit tables; no request correlation IDs on actions/routes; reindex/AI failures easy to miss. |
| ARCH-02 | HIGH | Confirmed | Dual logout: `logoutAction` revokes DB session; `GET /api/auth/session/end` only clears cookie (also linked from `requireUser` when session resolves null — fine — but direct use while authenticated is unsafe). Same root as AUTH-01. |
| ARCH-03 | LOW | Confirmed | Ticket vs knowledge download header helpers diverge after Phase 3B.1 hardening. |
| ARCH-04 | INFORMATIONAL | Confirmed | Stack: Next 16.4.5, React 19.3, Prisma 7.10, Zod 4, bcryptjs 3; `embedded-postgres` beta for local tests. |
| ARCH-05 | INFORMATIONAL | Confirmed | No `middleware.ts`; auth is layout/`requireUser` + service asserts (acceptable if consistently applied). |

---

## 4. Authentication and session findings

| ID | Severity | Status | Finding |
| --- | --- | --- | --- |
| **AUTH-01** | **HIGH** | Confirmed | `src/app/api/auth/session/end/route.ts` calls `clearSessionCookie()` only. Stolen cookie remains valid until `expiresAt`. Contrast: `logoutCurrentSession` in `auth-service.ts` sets `revokedAt`. |
| AUTH-02 | MEDIUM | Confirmed | Login IP rate limit applies only when `TRUST_PROXY=true` and forwarded IP present (`request-meta.ts`). Email limiter + account lockout still apply. |
| AUTH-03 | MEDIUM | Confirmed | `FixedWindowLimiter` is in-process `Map` — resets on restart; not shared across instances. |
| AUTH-04 | MEDIUM | Confirmed | Concurrent sessions allowed; `revokeUserSessions` exists but is not used on login. |
| AUTH-05 | LOW | Confirmed | Cookie `Secure` tied to `NODE_ENV === "production"` only (`cookie.ts`). |
| AUTH-06 | LOW | Confirmed | Distinct locked/disabled login messages enable limited account-state probing after thresholds. |
| AUTH-07 | INFORMATIONAL | Confirmed | No self-service password reset (admin temporary password only) — smaller attack surface. |

**Positive controls:** bcrypt cost 12; dummy hash timing on unknown email; SHA-256 session token storage; httpOnly + SameSite=Lax; expiry/revoked/inactive checks in `resolveSession`; lockout via settings; mustChangePassword gate; audit on auth events.

---

## 5. RBAC and authorisation findings

**Roles in code:** `SYSTEM_ADMIN`, `IT_MANAGER`, `TECHNICIAN` (not `IT_TECHNICIAN`), `EMPLOYEE`, `DEPARTMENT_HEAD`.

| ID | Severity | Status | Finding |
| --- | --- | --- | --- |
| RBAC-01 | MEDIUM | Confirmed | Ticket queue/visibility hardcodes `roleKeys.includes("TECHNICIAN")` in `tickets/access.ts` / `ticket-service.ts` — can diverge from permission catalog edits. |
| RBAC-02 | MEDIUM | Confirmed | Department scope uses role keys (`scope.ts`); multi-role `DEPARTMENT_HEAD`+`TECHNICIAN` becomes org-wide. Custom roles with `departments.read` may see all departments. |
| RBAC-03 | MEDIUM | Confirmed | `syncAccessCatalog` adds missing template grants but never revokes excess — privilege creep until manual drift reconcile. |
| RBAC-04 | LOW | Confirmed | Ticket activity feed discloses “Internal note added” / attachment upload summaries to viewers without `tickets.internal_note` (see TKT-01/TKT-04). |
| RBAC-05 | INFORMATIONAL | Confirmed | `tickets.export` / some AI admin permissions exist without matching UI — dead keys confuse audits. |

**IDOR / mass assignment (tickets, users, AI):** Create paths use Zod allowlists; requester and AI `source`/options are server-owned; conversation ownership enforced; internal comments/attachments filtered by permission. **No confirmed privilege-escalation mass-assignment** on ticket create.

UI hiding is **not** treated as sufficient — services generally `assertPermission` / ownership. Residual risk is activity metadata disclosure and role-key shortcuts above.

---

## 6. Ticket management findings

| ID | Severity | Status | Finding |
| --- | --- | --- | --- |
| TKT-01 | MEDIUM | Confirmed | Activity summary includes internal attachment `originalName` for all uploads; Activity UI shows it to any ticket viewer (`attachment-service.ts`, ticket detail page). |
| TKT-02 | LOW | Confirmed | Status change can move to `ASSIGNED` without `assigneeId` (`ticket-workflow-service.ts`). |
| TKT-03 | LOW | Confirmed | Missing ticket → 404; denied → Forbidden — existence oracle for authenticated users. |
| TKT-04 | LOW | Confirmed | “Internal note added.” activity visible without internal-note permission. |
| TKT-05 | INFORMATIONAL | Confirmed | `assignTicket` sets `ASSIGNED` from `NEW` outside the status transition matrix — likely intentional. |

**Positives:** Transition matrix + per-action permissions; priority from impact/urgency matrix; assignee role checks; employee cross-user deny tested; no generic Prisma spread update API.

---

## 7. Knowledge Base findings

| ID | Severity | Status | Finding |
| --- | --- | --- | --- |
| KB-01 | LOW | Potential | Single-article `reindexPublishedArticle` / `removeArticleFromIndex` lack `RetrievalIndexCaller`; currently only called from authenticated workflow paths. |
| KB-02 | MEDIUM | Confirmed | Publish/archive/restore swallow index errors via `.catch(() => undefined)` in `knowledge-article-service.ts` — RAG freshness/integrity can drift silently. |
| KB-03 | LOW | Confirmed | Index job secret compared with `!==` (not timing-safe) in `retrieval-access.ts`. |
| KB-04 | MEDIUM | Confirmed | `DocumentChunk.articleId` has no FK to articles — orphan/stale chunk risk if cleanup fails (retrieval still filters published IDs). |

**Positives:** Draft/review/publish workflow; published-only retrieval; RetrievalIndexCaller for bulk index; KB attachment mutate-in-draft; path containment; Content-Disposition helper; author email stripped for published-only readers; Phase 3B.1 security tests.

**Unpublished / rejected / archived in RAG:** Confirmed excluded via published-ID filter + deactivate-on-archive paths (happy path tested in Phase 3C). Silent index failure (KB-02) is the residual integrity gap — not a confirmed cross-user private-article leak while the published filter holds.

---

## 8. AI and RAG findings

| ID | Severity | Status | Finding |
| --- | --- | --- | --- |
| AI-01 | MEDIUM | Confirmed (latent egress) | `minimisePersonalInformation` applied to retrieval query/excerpts; **not** applied to chat history sent to providers or AI ticket troubleshooting summaries. Latent until external providers enabled. |
| AI-02 | MEDIUM | Potential | Prompt treats KB as data; mock resists naive injection; real HTTP adapters still throw after kill-switch. Future adapters need structured untrusted context delimiting. |
| AI-03 | LOW | Confirmed | Dual rate-limit accounting (retrieve + chat) burns hourly budget faster than config label implies. |
| AI-04 | INFORMATIONAL | Confirmed | External calls require `AI_ALLOW_EXTERNAL_PROVIDERS===true`; adapters call `requireExternalAiCallsAllowed` then throw — **no live HTTP** observed. |

**External provider exposure (current):** Blocked by default. Secrets expected in environment only (not in `AiConfiguration` rows). Usage metadata redaction helpers present.

**Cross-boundary retrieval:** Published KB is intentionally org-shared for `ai.use`. No confirmed path for unpublished article content into RAG under normal operation.

---

## 9. AI Assistant findings

| ID | Severity | Status | Finding |
| --- | --- | --- | --- |
| ASA-01 | LOW | Confirmed | Conversation existence oracle via distinct AppError vs ForbiddenError messages in actions (`ai-conversation-service.ts` / `toActionState`); page maps both to `notFound()`. |
| ASA-02 | — | Positive | Ownership enforced on get/send/rename/delete/feedback; lists filtered by `userId` (Phase 3D tested). |

**Positives:** Rate limits; grounded responses with mock; system prompt not exposed to client; feedback scoped; provider failures handled without enabling external HTTP.

---

## 10. AI-to-Ticket findings

| ID | Severity | Status | Finding |
| --- | --- | --- | --- |
| AITKT-01 | LOW | Potential | Stale `SUBMITTING` → `FAILED` not one atomic SQL with ticket check; mitigated by unique `tickets.ai_idempotency_key` + reconcile (Phase 3E scenarios 1–8). |
| AITKT-02 | MEDIUM | Confirmed (policy) | Troubleshooting summary embeds raw conversation text into ticket description (broader staff visibility). |
| AITKT-03 | LOW | Confirmed | No dedicated rate limit on prepare/confirm draft creation. |

**Verified positives:**

- Ticket creation only via `createTicket` (Ticket Service).
- Explicit `confirm=yes`.
- Requester = authenticated actor; ownership on conversation/submission.
- Unique idempotency key on submissions and tickets; concurrent confirm creates at most one ticket.
- Finalisation failure returns created ticket and reconciles on retry; does not mark `FAILED` when ticket exists.
- Fresh `SUBMITTING` not auto-retried; stale without ticket may become `FAILED`.

**Exactly-once messaging is not claimed** — at-most-one ticket + eventual submission reconcile (consistent with Phase 3E report).

---

## 11. Database and data integrity findings

| ID | Severity | Status | Finding |
| --- | --- | --- | --- |
| DATA-01 | MEDIUM | Confirmed | `DocumentChunk` / embeddings lack FK to `KnowledgeArticle` (schema + Phase 3C migration). |
| DATA-02 | MEDIUM | Confirmed | Attachment upload writes storage then DB; ticket CASCADE deletes rows without deleting files; disk orphans possible. |
| DATA-03 | MEDIUM | Confirmed | `AiTicketSubmission.ticketId` unique but no FK to `tickets`. |
| DATA-04 | MEDIUM | Confirmed | Knowledge publish transaction does not include reindex (see KB-02). |
| DATA-05 | LOW | Confirmed | Denormalized unbound IDs (`aiSuggestedCategoryId`, reserved `assetId`, version `categoryId`). |
| DATA-06 | LOW | Confirmed | `KnowledgeArticle.deletedAt` modelled but not written by services. |
| DATA-07 | LOW | Confirmed | Ticket create audit written outside ticket transaction. |
| DATA-08 | INFORMATIONAL | Confirmed | Passwords bcrypt; session tokens hashed; AI keys not in DB config rows. |

**Transaction boundaries:** Ticket create = single txn for number+row+activity. AI confirm = multi-step with unique-key recovery (documented). Knowledge publish = DB txn then best-effort index.

---

## 12. File and attachment security findings

| ID | Severity | Status | Finding |
| --- | --- | --- | --- |
| FILE-01 | MEDIUM | Confirmed | `sniffMime` falls back to client `file.type` when magic bytes do not match (`attachment-service.ts` and knowledge attachment service) — forged image MIME + matching extension can store arbitrary bytes. |
| FILE-02 | MEDIUM | Confirmed | Ticket download Content-Disposition is ad-hoc quote strip only (`api/tickets/attachments/[id]/route.ts`); KB uses `contentDispositionAttachment()`. |
| FILE-03 | LOW | Confirmed | Internal attachment missing → 400 vs forbidden → 403 (existence oracle). |
| FILE-04 | LOW | Potential | No ticket attachment delete / disk GC. |
| FILE-05 | LOW | Potential | `text/plain` accepts any payload claiming plain text (mitigated by forced download + nosniff). |

**Positives:** Auth + view ACL on download; internal flag; 5 MB limit; extension map; random keys under `.data/attachments` (not public web root); path `..` rejection + root containment; Cache-Control private/no-store; global nosniff.

---

## 13. OWASP-related assessment

| Theme | Assessment |
| --- | --- |
| Broken access control | Generally strong at service layer; residual activity metadata leaks; TECHNICIAN role-key shortcuts; session revoke gap. |
| Injection | Parameterized `$queryRaw` for numbering; `$executeRawUnsafe` limited to test helpers. No confirmed SQLi in app paths. |
| Cryptographic failures | Passwords/sessions hashed appropriately. |
| Authentication failures | Lockout + email rate limit present; IP limit conditional; in-memory limiters. |
| Security misconfiguration | Headers: frame deny, nosniff, referrer, permissions-policy. **Missing CSP and HSTS** (SEC-01 MEDIUM). |
| XSS | No `dangerouslySetInnerHTML` found; React text escaping; downloads forced attachment. |
| CSRF | Server Actions + SameSite=Lax reasonable; **GET session/end is CSRF-able cookie clear** and skips revoke (SEC-03 / AUTH-01). |
| SSRF | Latent when LOCAL/OpenAI HTTP enabled — no URL allowlist yet (SEC-05 LOW / Potential). |
| Logging / monitoring | Audit rich for mutations; operational metrics thin (ARCH-01). |
| DoS / resource | AI rate limits; attachment size limit; draft spam without ticket rate limit (AITKT-03). |

| ID | Severity | Status | Finding |
| --- | --- | --- | --- |
| SEC-01 | MEDIUM | Confirmed | No Content-Security-Policy or Strict-Transport-Security in `next.config.ts`. |
| SEC-03 | MEDIUM | Confirmed | GET `/api/auth/session/end` mutates session cookie without CSRF token and without DB revoke. |
| DEP-01 | MEDIUM | Confirmed | `npm audit --omit=dev` reports High ReDoS in `effect` via Prisma config CLI chain (`GHSA-7589-6fvf-x4pw`). Primarily tooling/CLI exposure; force-fix to Prisma 6 is a breaking downgrade — treat carefully in 3F.2. |

---

## 14. Testing coverage assessment

| Suite | Covers |
| --- | --- |
| `auth` / `authorization` / `administration` / `rules` | Phase 1 auth, RBAC, admin |
| `phase2a` / `2c` / `2d` | Tickets, workflow, attachments |
| `phase3a` / `3b` / `3b1` | Knowledge + KB security hardening |
| `phase3c` / `3d` / `3e` | RAG, assistant, AI-to-ticket + 8 idempotency scenarios |

| ID | Severity | Gap |
| --- | --- | --- |
| TEST-01 | MEDIUM | No tests for attachment disk/DB orphan behaviour. |
| TEST-02 | MEDIUM | Publish succeeds when reindex throws — silent catch unasserted. |
| TEST-03 | MEDIUM | Ticket Content-Disposition not covered (KB-R06 only). |
| TEST-04 | MEDIUM | No session-end revoke / CSRF tests for `/api/auth/session/end`. |
| TEST-05 | MEDIUM | Concurrent coverage weak outside ticket numbers + Phase 3E. |
| TEST-06 | LOW | DocumentChunk orphan / no-FK untested. |
| TEST-07 | LOW | No CSP/header smoke; no Server Action origin rejection tests. |
| TEST-08 | LOW | No future SSRF/URL allowlist tests for provider HTTP. |
| TEST-09 | INFORMATIONAL | No automated browser E2E; manual UI only. |

Do **not** treat Phase 3E idempotency tests as covering session/KB attachment MIME issues.

---

## 15. Positive security controls already implemented

1. bcrypt (12) + password policy; login anti-enumeration timing.  
2. Opaque session cookie; SHA-256 token hash; revoke on proper logout / password change / deactivate paths.  
3. Permission catalog + role templates; `assertPermission` in services; page permission helpers.  
4. Zod allowlists; server-owned requester/`source`/AI options.  
5. Ticket visibility scopes; internal notes/attachments gated.  
6. Private attachment storage with path containment.  
7. Knowledge workflow + published-only RAG + RetrievalIndexCaller.  
8. AI kill-switch; adapters fail closed; config secrets out of DB.  
9. Conversation ownership; AI ticket idempotency + reconcile.  
10. Audit logging on sensitive mutations; security headers baseline (frame/nosniff/referrer).  
11. Substantial automated tests including Phase 3B.1 and 3E failure scenarios.

---

## 16. Findings register (by severity)

### CRITICAL — 0

None.

### HIGH — 1 confirmed

| ID | Module | Summary |
| --- | --- | --- |
| AUTH-01 / ARCH-02 / SEC-03 | Auth | Session end clears cookie without revoking server session; GET also CSRF-clears cookie. |

### MEDIUM — confirmed / material

| ID | Module | Summary |
| --- | --- | --- |
| AUTH-02 | Auth | IP login rate limit often inactive without TRUST_PROXY |
| AUTH-03 | Auth | In-memory rate limiters |
| AUTH-04 | Auth | Concurrent sessions not revoked on re-login |
| RBAC-01 | RBAC | TECHNICIAN role-key ticket access vs catalog |
| RBAC-02 | RBAC | Department scope via role keys / multi-role widen |
| RBAC-03 | RBAC | Catalog sync never revokes excess grants |
| TKT-01 | Tickets | Internal attachment filenames in Activity |
| FILE-01 | Files | MIME sniff falls back to client type |
| FILE-02 | Files | Weak ticket Content-Disposition vs KB |
| KB-02 / DATA-04 | Knowledge | Silent reindex failure after publish/archive |
| KB-04 / DATA-01 | Knowledge/DB | DocumentChunk without FK |
| DATA-02 | Files/DB | Attachment disk orphans |
| DATA-03 | AI-Ticket/DB | Submission ticketId without FK |
| AI-01 | AI | Chat/history/ticket summary PII not minimised |
| AI-02 | AI | Prompt-injection hardening incomplete for future real providers |
| AITKT-02 | AI-Ticket | Raw chat copied into tickets |
| SEC-01 | AppSec | Missing CSP / HSTS |
| DEP-01 | Dependencies | Prisma/`effect` ReDoS advisory |
| ARCH-01 | Ops | Thin observability |
| TEST-01…05 | QA | Material test gaps listed above |

### LOW / INFORMATIONAL

AUTH-05–07, RBAC-04–05, TKT-02–05, KB-01/03, AI-03–04, ASA-01, AITKT-01/03, FILE-03–05, DATA-05–08, SEC-05, TEST-06–09, ARCH-03–05.

---

## 17. Recommended remediation priorities (Phase 3F.2 preview)

1. **P0 / go-live blocker:** AUTH-01 — revoke session in `/api/auth/session/end`; prefer POST logout only for cookie clear.  
2. **P0:** FILE-01 — require magic-byte match for binary types; never trust client MIME for images/PDF.  
3. **P0:** TKT-01 / TKT-04 / RBAC-04 — filter activity (and summaries) by internal-note permission.  
4. **P1:** FILE-02 — reuse `contentDispositionAttachment` on ticket downloads.  
5. **P1:** KB-02 — log/audit/retry reindex failures; do not fail open silently.  
6. **P1:** AUTH-02/03/04 — document TRUST_PROXY; shared rate-limit store; session revoke-on-login option.  
7. **P1:** SEC-01 — add CSP (start report-only) and HSTS for HTTPS deployments.  
8. **P1:** DATA-02 — transactional upload or compensating delete; GC on ticket/attachment delete.  
9. **P2:** RBAC-01–03 — permission-driven scopes; controlled grant reconcile.  
10. **P2 before external AI:** AI-01/AI-02/AITKT-02 — minimise chat to providers; delimit untrusted context; ticket PII policy.  
11. **P2:** DATA-01/03 — additive FKs where safe; DEP-01 Prisma advisory path.  
12. **P2:** Expand negative/security tests (TEST-*).

Detailed backlog: `PHASE3F1_REMEDIATION_BACKLOG.md`.

---

## 18. Go-live blockers

**Block production go-live (or treat as must-fix before wide release):**

1. **AUTH-01** — session revoke on end/logout paths.  
2. **FILE-01** — MIME trust bypass on attachments.  
3. **TKT-01** — internal filename disclosure via Activity.

**Block enabling external AI providers (separate from internal mock go-live):**

4. **AI-01 / AI-02 / AITKT-02** — PII minimisation and prompt/context hardening.

**Non-blockers but required soon after:** CSP/HSTS, reindex reliability, disk orphan GC, rate-limit durability, RBAC drift reconcile.

---

## 19. Items requiring manual verification

1. Cookie `Set-Cookie` attributes in each deployed environment (Secure/HTTPS).  
2. Behaviour of `/api/auth/session/end` with a copied session cookie (AUTH-01 proof).  
3. `TRUST_PROXY` and real client IP behind reverse proxy.  
4. Role-permission drift on long-lived `helpdesk` DB vs templates (inspector script).  
5. Employee view of ticket with internal note + internal attachment (activity vs list).  
6. Upload forged `evil.png` with random bytes (FILE-01).  
7. Publish article when embedding provider forced to fail (KB-02).  
8. Multi-instance rate-limit behaviour under load.  
9. Backup/restore of PostgreSQL + `.data/attachments` (no automated recovery tests).  
10. Browser UX for AI assistant / ticket draft (no E2E suite).

---

## 20. Overall technical risk assessment

| Dimension | Rating | Notes |
| --- | --- | --- |
| Auth / session | Medium–High until AUTH-01 fixed | Otherwise solid hashing and lockout |
| RBAC / cross-user | Medium | Service asserts strong; role-key + activity leaks |
| Tickets / attachments | Medium | ACL good; MIME + activity + orphans |
| Knowledge / RAG | Low–Medium | Published filter strong; silent index + no FK |
| AI data leakage | Low **now** (kill-switch); Medium **if** external enabled | |
| External provider exposure | Low (blocked) | Must stay off until AI-01/02 done |
| Data integrity | Medium | Orphans, non-atomic index, missing FKs |
| Test coverage | Medium | Strong 3B.1/3E; gaps elsewhere |
| **Overall (mock AI, internal)** | **Medium** | |
| **Overall (external AI on)** | **High** until AI remediations | |

---

## 21. Final audit summary

### Totals by severity (deduplicated primary IDs)

| Severity | Count (approx.) |
| --- | --- |
| CRITICAL | **0** |
| HIGH | **1** (AUTH-01) |
| MEDIUM | **~20** material items (auth, RBAC, files, KB/DB, AI latent, headers, deps, tests) |
| LOW | **~20** |
| INFORMATIONAL | **~10** |

### Confirmed vulnerabilities vs potential risks

- **Confirmed (exploitable or clearly broken control under stated conditions):** AUTH-01, FILE-01, FILE-02, TKT-01/TKT-04, KB-02, SEC-01/SEC-03 aspects, MIME/activity/session issues above.  
- **Potential / latent:** AI-01/02 (until external AI), SSRF on future HTTP, DocumentChunk races, ticket draft spam, concurrent KB workflows.  
- **Could not fully verify without manual env:** multi-node rate limits, production cookie Secure, live DB drift, backup restore.

### Critical and High

- Critical: none.  
- High: **AUTH-01** session end without revoke.

### Data integrity risks

DocumentChunk without FK; attachment disk orphans; AI submission ticketId without FK; silent reindex; audit outside ticket txn.

### RBAC / cross-user risks

TECHNICIAN role-key access; department scope widen; activity metadata leaks; existence oracles (low). No confirmed employee read of another user’s ticket body or AI conversation when ACLs hold.

### AI data leakage / external provider risks

External calls disabled. Published KB shared by design. Chat PII can leave org when providers enabled. Ticket summaries copy raw chat.

### Test coverage gaps

Session-end, MIME forgery, ticket Content-Disposition, publish/reindex failure, orphans, concurrent KB/workflow, CSP, browser E2E, backup/recovery.

### Recommended Phase 3F.2 execution order

1. AUTH-01 (+ CSRF-safe logout).  
2. FILE-01 + FILE-02 + TKT-01/04 activity filtering.  
3. KB-02 observability/retry + SEC-01 headers.  
4. AUTH rate-limit/session policy + DATA-02 storage GC.  
5. RBAC permission-driven scope + drift reconcile.  
6. AI-01/02/AITKT-02 **before** any external provider approval.  
7. Additive FK/integrity migrations + DEP-01 review.  
8. Expand negative/security/concurrency tests.

---

## 22. Stop condition

Phase 3F.1 audit and deliverables are complete:

- `PHASE3F1_SECURITY_TECHNICAL_AUDIT_REPORT.md`  
- `PHASE3F1_REMEDIATION_BACKLOG.md`

**No remediation was performed. Phase 3F.2 was not started.**

Awaiting explicit project-owner review and approval.
