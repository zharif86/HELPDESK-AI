# Phase 3B.1 – Security Hardening Completion Report

**Project:** AI IT Helpdesk  
**Authorisation:** Phase 3B.1 only  
**Date:** 28 Nov 2026  
**Basis:** Findings in `PHASE3_PRE_PHASE3C_REVIEW.md`  
**Phase 3C:** Not implemented (stop condition observed)

---

## Executive summary

Phase 3B.1 hardened Knowledge Base retrieval access, attachment lifecycle integrity, storage path containment, author email exposure, and download filename encoding. Role-permission drift was inspected (no excess/missing grants on `helpdesk` or `helpdesk_test`). A five-role **service-level** access matrix was automated. AI data-protection design for Phase 3C is documented only — no outbound AI calls were made.

**Automated result:** 10 test files / **45 tests passed**. TypeScript, ESLint (changed files), and Prisma validate succeeded. **No database migrations** were added or edited. **No permissions were revoked.**

---

## Finding resolutions

### KB-R01 — Retrieval index access boundary

| | |
| --- | --- |
| **Root cause** | `listArticlesForRetrievalIndex` queried published articles with no actor/job gate. |
| **Changes** | Introduced `RetrievalIndexCaller` (`user` + `knowledge.read`, or `system_job` + `KNOWLEDGE_INDEX_JOB_SECRET`). Documented access model in code JSDoc, `SECURITY.md`, and `docs/AI_DATA_PROTECTION_PHASE3C.md`. Published-only / non-deleted filter preserved. Not exposed via Server Actions. |
| **Files** | `src/server/knowledge/retrieval-access.ts` (new); `src/server/services/knowledge-article-service.ts`; `SECURITY.md`; `tests/phase3a-knowledge.test.ts`; `tests/phase3b1-security.test.ts` |

### KB-R02 — Attachment approval integrity

| | |
| --- | --- |
| **Root cause** | Uploads allowed on `APPROVED` articles, so files could join published content without re-review. |
| **Changes** | Mutations restricted to `DRAFT` via `canMutateKnowledgeAttachments`. Detail UI `canAttach` already DRAFT-only. Publish writes audit `knowledge_article.published_attachment_set` with attachment id/name/mime/size for traceability. Existing download auth unchanged. |
| **Files** | `src/server/knowledge/attachment-policy.ts` (new); `src/server/services/knowledge-attachment-service.ts`; `src/server/services/knowledge-article-service.ts`; `src/app/(app)/knowledge/[id]/page.tsx`; `tests/phase3b1-security.test.ts` |

### KB-R03 — Local storage path containment (Windows)

| | |
| --- | --- |
| **Root cause** | Root check used bare `startsWith(ROOT)`, unsafe for sibling prefix paths. |
| **Changes** | `isPathInsideRoot` resolves paths, requires `ROOT + sep` prefix, lowercases on Windows. |
| **Files** | `src/server/storage/local-private.ts`; `tests/phase3b1-security.test.ts` |

### KB-R04 — Role permission drift

| | |
| --- | --- |
| **Root cause** | `syncAccessCatalog` is add-only; long-lived DBs could retain excess grants. |
| **Changes** | Read-only inspector + reconciliation **proposal** (not executed). Live inspection of `helpdesk` and `helpdesk_test`. **No automatic revoke.** |
| **Files** | `src/server/access/role-permission-audit.ts` (new); `scripts/inspect-role-permission-drift.mts` (new); `tests/phase3b1-security.test.ts` |
| **Findings** | See [Permission drift findings](#permission-drift-findings). |

### KB-R05 — Author email exposure

| | |
| --- | --- |
| **Root cause** | Article include always returned author/reviewer email to published readers. |
| **Changes** | `getKnowledgeArticle` redacts email to `null` when caller lacks `knowledge.read`. |
| **Files** | `src/server/services/knowledge-article-service.ts`; `tests/phase3b1-security.test.ts` |

### KB-R06 — Attachment download filename encoding

| | |
| --- | --- |
| **Root cause** | Content-Disposition only stripped quotes. |
| **Changes** | ASCII fallback + RFC 5987 `filename*` via `contentDispositionAttachment`. |
| **Files** | `src/server/http/download-filename.ts` (new); `src/app/api/knowledge/attachments/[id]/route.ts`; `tests/phase3b1-security.test.ts` |

### KB-R09 — Five-role access verification

| | |
| --- | --- |
| **Root cause** | Pre-3C review lacked a full five-role matrix. |
| **Changes** | Automated service-level matrix covering dashboard, listing, create, categories/tags, published/draft access, approval/publish deny, draft vs published attachment open. |
| **Files** | `tests/phase3b1-security.test.ts` |
| **Browser** | Not executed in this environment (see [Manual / browser tests](#manual--browser-tests)). |

---

## Additional deliverable — Phase 3C AI data protection design

Design-only document: [`docs/AI_DATA_PROTECTION_PHASE3C.md`](docs/AI_DATA_PROTECTION_PHASE3C.md)

Covers: published-only retrieval; PII minimisation; attachment exclusion default for RAG v1; provider selection/routing; no silent fallback; AI audit without secrets; credential separation from client responses.

**No organisational content was sent to external AI providers.**

---

## Files modified / added

### Added

- `src/server/knowledge/retrieval-access.ts`
- `src/server/knowledge/attachment-policy.ts`
- `src/server/access/role-permission-audit.ts`
- `src/server/http/download-filename.ts`
- `scripts/inspect-role-permission-drift.mts`
- `tests/phase3b1-security.test.ts`
- `docs/AI_DATA_PROTECTION_PHASE3C.md`
- `PHASE3B1_SECURITY_HARDENING_REPORT.md` (this file)

### Modified

- `src/server/services/knowledge-article-service.ts`
- `src/server/services/knowledge-attachment-service.ts`
- `src/server/storage/local-private.ts`
- `src/app/api/knowledge/attachments/[id]/route.ts`
- `src/app/(app)/knowledge/[id]/page.tsx` (confirm DRAFT-only attach)
- `tests/phase3a-knowledge.test.ts`
- `SECURITY.md`

---

## Database changes

| Item | Result |
| --- | --- |
| Migrations created/edited | **None** |
| Destructive SQL / reset | **None** (tests continue to truncate `helpdesk_test` only, as before) |
| Production DB modification | **None** |
| Permission rows deleted | **None** |

---

## Permission drift findings

Inspected with `npx tsx scripts/inspect-role-permission-drift.mts` against:

| Database | Result |
| --- | --- |
| `helpdesk` (dev) | **No drift** — all five system roles match `ROLE_TEMPLATES` |
| `helpdesk_test` | **No drift** — identical to templates |
| Cross-DB | Grant sets **identical** between `helpdesk` and `helpdesk_test` |

Counts: SYSTEM_ADMIN 42, IT_MANAGER 28, TECHNICIAN 14, EMPLOYEE 8, DEPARTMENT_HEAD 11.

### Proposed safe reconciliation (not executed)

1. Run `inspectSystemRolePermissionDrift()` / the inspect script; retain the report.  
2. Confirm each `excessKeys` entry is unintended.  
3. Only after explicit owner approval: remove excess grants for `isSystem` roles in a transaction with audit `role.permissions.reconciled`.  
4. Re-run inspect + `syncAccessCatalog` (add-only) to confirm alignment.  

Module: `proposeSystemRolePermissionReconciliation()` in `src/server/access/role-permission-audit.ts`.

---

## Tests executed and results

| Check | Result |
| --- | --- |
| Full Vitest suite (`npm test`) | **Pass** — 10 files, **45** tests |
| New Phase 3B.1 security tests | **Pass** (R01–R06, R04, R09 matrix) |
| TypeScript (`npm run typecheck`) | **Pass** |
| ESLint on changed files | **Pass** (exit 0) |
| Prisma validate | **Pass** (schema valid) |
| Role drift inspect script | **Pass** (no drift) |

### New automated coverage highlights

- Index denied for employee; allowed for manager; system job requires configured secret  
- Attachment upload blocked after submit/approve/publish; publish audit records attachment set  
- Windows-style sibling path rejected by `isPathInsideRoot`  
- Author email null for employee on published article  
- Content-Disposition ASCII + `filename*` without CR/LF  
- Fresh DB drift empty; five-role service matrix for KB operations  

---

## Manual / browser tests

| Scenario | Status |
| --- | --- |
| Signed-in browser matrix for all five roles against `/knowledge/*` URLs | **Not executed** — no authenticated multi-role browser session was run in this phase |
| HTTP download of draft attachment as EMPLOYEE via browser | **Not executed** (covered at service layer: `openKnowledgeAttachment` denies draft for readers) |
| Production reverse-proxy CSRF/origin behaviour | **Not executed** (unchanged Phase 1 posture) |

Service-level R09 matrix **was** executed and passed in Vitest.

---

## Remaining risks

1. **Browser UI gaps** — Page gates exist, but a signed-in five-role browser walkthrough is still recommended before production 3C.  
2. **Add-only sync** — Future custom grants on system roles will not auto-heal; use the proposed reconciliation only with owner approval.  
3. **Attachment binary content** — Still downloadable by published readers; Phase 3C must keep RAG v1 attachment-text **off** by default (design note).  
4. **KB-R07 rate limiting** — Not in 3B.1 scope; residual DoS/abuse surface on KB reads/uploads.  
5. **Index secret ops** — `KNOWLEDGE_INDEX_JOB_SECRET` must be set (≥16 chars) before any system reindex job; unset correctly fails closed.  
6. **Phase 3C not built** — Design documented; runtime AI controls still required before outbound provider use.

---

## Phase 3C data protection design

See [`docs/AI_DATA_PROTECTION_PHASE3C.md`](docs/AI_DATA_PROTECTION_PHASE3C.md). Summary:

- Published-only retrieval via authorised `RetrievalIndexCaller`  
- Strip/minimise PII (especially emails) before provider payloads  
- Exclude attachments from RAG v1 by default  
- Explicit provider routing; **no silent fallback**  
- Audit AI usage without storing secrets  
- Keep credentials server-side only  

---

## Stop condition

Phase 3B.1 is complete. **Phase 3C was not implemented.**

Awaiting explicit project owner approval before any Phase 3C work.
