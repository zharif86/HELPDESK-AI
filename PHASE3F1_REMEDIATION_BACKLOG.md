# Phase 3F.1 – Remediation Backlog

**Project:** AI IT Helpdesk  
**Source:** `PHASE3F1_SECURITY_TECHNICAL_AUDIT_REPORT.md`  
**Mode:** Planning only — **do not execute** until Phase 3F.2 is explicitly authorised  
**Date:** 28 Nov 2026  

Rules for future remediation: additive migrations only; no rewrite of applied migrations; no DB reset; no external AI activation without separate approval; preserve Phase 1–3E behaviour unless a finding requires a deliberate security change.

---

## Priority legend

| Priority | Meaning |
| --- | --- |
| **P0** | Go-live / wide-release blocker |
| **P1** | Fix in first remediation wave |
| **P2** | Planned hardening / before external AI |
| **P3** | Improvement / tech debt |

---

## Wave A — P0 (go-live blockers)

### A1. AUTH-01 — Revoke session on session end
| | |
| --- | --- |
| **Severity** | HIGH |
| **Depends on** | None |
| **Work** | Update `src/app/api/auth/session/end/route.ts` to read cookie → `logoutCurrentSession` → `clearSessionCookie`. Prefer POST/Server Action for logout; keep GET only if it also revokes. Align idle/forced redirects. |
| **Verify** | Copy session cookie → hit end route → reuse cookie → `resolveSession` must be null. Automated test in `tests/auth.test.ts`. |

### A2. FILE-01 — Enforce magic-byte MIME for binaries
| | |
| --- | --- |
| **Severity** | MEDIUM (blocker for attachment trust) |
| **Depends on** | None |
| **Work** | In ticket + knowledge `sniffMime` / upload paths: for PNG/JPEG/WebP/PDF require magic match; never accept client MIME when sniff fails. Keep text/plain policy explicit. |
| **Verify** | Random bytes as `evil.png` / `image/png` rejected; real PNG accepted (`phase2d` + KB attachment tests). |

### A3. TKT-01 / TKT-04 / RBAC-04 — Hide internal activity from unauthorised viewers
| | |
| --- | --- |
| **Severity** | MEDIUM |
| **Depends on** | None |
| **Work** | Filter ticket activities (and upload summaries) using `canReadInternalNotes`. Generic summary for internal uploads (“Internal attachment uploaded”) without `originalName`. |
| **Verify** | Employee opens ticket with internal note + internal file — Activity omits names/events; attachment list still empty for internals. |

---

## Wave B — P1 (first remediation wave)

### B1. FILE-02 — Align ticket Content-Disposition with KB helper
| | |
| --- | --- |
| **Severity** | MEDIUM |
| **Depends on** | None (reuse `contentDispositionAttachment`) |
| **Work** | Ticket download route uses shared helper from `download-filename.ts`. |
| **Verify** | Names with quotes/`../`/Unicode; no 500; safe `filename` + `filename*`. |

### B2. KB-02 / DATA-04 — Reindex failure visibility
| | |
| --- | --- |
| **Severity** | MEDIUM |
| **Depends on** | Optional: job queue later |
| **Work** | Replace silent `.catch(() => undefined)` with audit/log + retry hook or fail-closed operational alert. Do not leave published articles silently unindexed without record. |
| **Verify** | Stub reindex throw → audit/metric asserted; retrieval still excludes archived IDs. |

### B3. SEC-01 — Security headers
| | |
| --- | --- |
| **Severity** | MEDIUM |
| **Depends on** | Deploy HTTPS for HSTS |
| **Work** | Add CSP (start Report-Only), HSTS for production HTTPS, consider COOP. Validate AI/chat UI still loads. |
| **Verify** | Header smoke test or manual DevTools check on `/login` and `/ai-assistant`. |

### B4. AUTH-02 / AUTH-03 / AUTH-04 — Session & rate-limit durability
| | |
| --- | --- |
| **Severity** | MEDIUM |
| **Depends on** | Deploy topology (proxy / multi-instance) |
| **Work** | Document/require `TRUST_PROXY`; consider shared limiter store; optional revoke other sessions on login (`revokeUserSessions`). |
| **Verify** | IP limit with/without proxy; second browser after “sign out elsewhere” policy. |

### B5. DATA-02 — Attachment storage orphan handling
| | |
| --- | --- |
| **Severity** | MEDIUM |
| **Depends on** | FILE-04 delete design optional |
| **Work** | Compensating `storage.remove` on DB create failure; on ticket/attachment delete remove files; optional GC script for `.data/attachments`. |
| **Verify** | Force DB fail after put → file removed; delete attachment → open 404 and file gone. |

### B6. TEST-01…05 — Security regression tests for Wave A/B
| | |
| --- | --- |
| **Severity** | MEDIUM |
| **Depends on** | A1–A3, B1–B2 |
| **Work** | Add tests listed under each item; session-end, MIME forgery, activity filter, ticket Content-Disposition, reindex failure. |
| **Verify** | `npm test` green; typecheck/lint/prisma validate. |

---

## Wave C — P2 (hardening / before external AI)

### C1. AI-01 / AI-02 / AITKT-02 — Provider & ticket PII / injection
| | |
| --- | --- |
| **Severity** | MEDIUM (latent until external AI) |
| **Depends on** | Explicit approval before enabling providers |
| **Work** | Minimise PII on chat/history before provider `chat()`; delimit untrusted KB/user content; ticket summary redaction or UI warning; post-filter invented citations when HTTP adapters ship. |
| **Verify** | Orchestration/ticket tests with email/phone/password patterns; injection fixtures for real adapter contracts. |

### C2. RBAC-01 / RBAC-02 / RBAC-03 — Permission-driven scope + drift reconcile
| | |
| --- | --- |
| **Severity** | MEDIUM |
| **Depends on** | Owner decision on multi-role least privilege |
| **Work** | Drive technician queue from permissions; clarify department scope; controlled revoke of excess template grants with audit (reuse drift helpers). |
| **Verify** | Permission-stripped TECHNICIAN key behaviour; dept-head+tech matrix; drift inspector before/after. |

### C3. DATA-01 / DATA-03 / KB-04 — Additive referential integrity
| | |
| --- | --- |
| **Severity** | MEDIUM |
| **Depends on** | Data cleanup of any orphans first |
| **Work** | Additive FK migrations for chunks→articles and submissions→tickets where safe; or enforced join in retrieval. |
| **Verify** | Migrate deploy on helpdesk + helpdesk_test; orphan insert fails; Phase 3C/3E still pass. |

### C4. DEP-01 — Prisma / effect advisory
| | |
| --- | --- |
| **Severity** | MEDIUM |
| **Depends on** | Upstream Prisma release |
| **Work** | Track GHSA-7589-6fvf-x4pw; upgrade when Prisma ships fixed `effect` — **avoid** `npm audit fix --force` downgrade to Prisma 6 without plan. |
| **Verify** | `npm audit` clean or accepted residual documented. |

### C5. AUTH-05 / AUTH-06 / TKT-02 / TKT-03 / FILE-03 — Smaller authz polish
| | |
| --- | --- |
| **Severity** | LOW |
| **Work** | Cookie Secure env flag; uniform not-found on ticket/attachment deny; disallow ASSIGNED without assignee; generic login messages where policy allows. |
| **Verify** | Matching status codes for missing vs forbidden; workflow unit tests. |

### C6. AITKT-03 / AI-03 / ASA-01 / KB-01 / KB-03
| | |
| --- | --- |
| **Severity** | LOW |
| **Work** | Rate-limit AI ticket prepare; unify AI rate accounting; uniform conversation errors; RetrievalIndexCaller on single-article index; timing-safe secret compare. |
| **Verify** | Targeted unit/integration tests. |

---

## Wave D — P3 (improvements)

| ID | Work | Verify |
| --- | --- | --- |
| FILE-04 / FILE-05 | Ticket attachment delete UI + text/plain policy | Delete + download tests |
| ARCH-01 | Request IDs / metrics for AI & reindex | Log sample review |
| DATA-05–07 | Soft-delete story; audit-in-txn optional | Schema/service alignment |
| RBAC-05 | Implement or remove unused permissions | Catalog + UI consistency |
| TEST-07–09 | CSP smoke, SSRF allowlist stubs, browser E2E, backup drill | Manual + automated |
| SEC-05 | URL allowlist for LOCAL_AI_BASE_URL when HTTP enabled | Negative SSRF tests |

---

## Dependency graph (simplified)

```
A1 AUTH-01 ──┐
A2 FILE-01 ──┼──► B6 security regression tests
A3 TKT-01 ───┘

B1 FILE-02 ──► B6
B2 KB-02 ────► C3 FKs (optional order)
B5 DATA-02 ──► FILE-04 (P3)

C1 AI hardening ──► (gate) external provider approval
C2 RBAC ──► independent
C4 DEP-01 ──► independent (upstream)
```

---

## Suggested Phase 3F.2 execution order

1. Wave A (A1 → A2 → A3)  
2. Wave B (B1, B2, B3, B4, B5) + B6 tests after each cluster  
3. Full suite / typecheck / lint / prisma validate  
4. Wave C before any external AI decision  
5. Wave D as capacity allows  

**Do not start Wave A until Phase 3F.2 is authorised.**

---

## Out of scope for this backlog file

- Implementing fixes  
- Enabling `AI_ALLOW_EXTERNAL_PROVIDERS`  
- Database resets or permission revokes without a controlled reconcile plan  
- Phase 3F.2 code changes  

Awaiting project-owner approval.
