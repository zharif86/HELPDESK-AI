# Phase 3A + 3B – Pre–Phase 3C security and integration review

**Project:** AI IT Helpdesk  
**Scope:** Read-only inspection of Knowledge Base foundation (3A) and UI (3B)  
**Date:** 28 Nov 2026  
**Method:** Code inspection of services, actions, routes, storage, RBAC catalogue, pages, and automated tests. No source, migration, dependency, or database changes were made during this review.  
**Automated suite context:** Last known full run reported **9 files / 38 tests passed**. Passing tests are **not** treated as security assurance.

---

## Verification legend

| Label | Meaning |
| --- | --- |
| **Verified and tested** | Supported by automated tests that exercise the behaviour |
| **Verified by code inspection only** | Behaviour is clear in source; no dedicated automated/browser proof in this review |
| **Not verified** | Could not be confirmed from available evidence |
| **Requires manual testing** | Needs signed-in browser checks across roles/URLs |

---

## Executive assessment

### READY WITH CONDITIONS

Phase 3A/3B provide a coherent Knowledge Base with server-side RBAC, workflow transitions, published-only search helpers, private attachment storage patterns aligned with Phase 2, and UI gated by the same permissions. Automated tests cover core deny paths for technician/employee/department head create/approve/publish and draft read denial.

Proceeding to Phase 3C is **acceptable only if** the conditions in the final section are accepted and scheduled (preferably before or at the start of 3C). There is **no Critical finding** that blocks all progress, but several **High/Medium** items would become more serious once article text (and possibly attachment-derived text) is sent to external AI providers.

---

## Coverage matrix (review areas)

| # | Area | Outcome |
| --- | --- | --- |
| 1 | RBAC across five roles | Largely sound; catalogue matches approved policy. Sync is add-only. |
| 2 | Direct URL access | Pages re-check permissions; draft detail denied in services/tests. Full five-role browser matrix not run here. |
| 3 | Server Actions auth + validation | Dual check (action + service) + Zod on services. |
| 4 | Workflow integrity | `KNOWLEDGE_TRANSITIONS` enforced in `transitionArticle`. |
| 5 | Attachment upload/download/delete | Auth, type sniff, size cap, private keys; some lifecycle gaps. |
| 6 | Private storage / path traversal | Regex + `..` block; Windows `startsWith` root check is imperfect. |
| 7 | Version / review history | Snapshots + review rows; manager-only in UI. |
| 8 | Audit logging | Present on create/update/workflow/feedback/attachments. |
| 9 | Published-only retrieval | Enforced in search + index helper filter; index helper unauthenticated. |
| 10 | Phase 1/2/3A regression | No migration rewrite observed; suite still green at last run. |
| 11 | RAG readiness | Published filter + `sourceRef` exist; no auth on index API; no reindex hooks yet. |
| 12 | AI provider data exposure risk | Published corpus + author email + attachments are the main outbound risk surface for 3C. |

---

## Findings

### KB-R01 — `listArticlesForRetrievalIndex` has no actor or permission gate

| | |
| --- | --- |
| **Severity** | **High** (for Phase 3C integration; currently Medium blast radius) |
| **Affected** | `src/server/services/knowledge-article-service.ts` (`listArticlesForRetrievalIndex`) |
| **Evidence** | Function queries all `PUBLISHED` articles with full body fields and takes **no `Actor`**. No `assertPermission`. It is not exposed as a route today, but Phase 3C will call it (or equivalent) for RAG indexing/retrieval. |
| **Impact** | Easy to wire into a chat/index job without re-applying access policy; increases risk of dumping organisational KB content into logs, jobs, or provider payloads without an explicit authorisation boundary. |
| **Remediation** | Require an actor (or system job principal) and document that only server-side indexing with `knowledge.read` / dedicated index permission / admin-configured job may call it. Never expose via a public Server Action. |
| **Verification** | Verified by code inspection only |

### KB-R02 — Attachments may be added after approval without re-review

| | |
| --- | --- |
| **Severity** | **Medium** |
| **Affected** | `src/server/services/knowledge-attachment-service.ts`; detail UI `canAttach` for `APPROVED` |
| **Evidence** | Upload is blocked for `PUBLISHED` / `ARCHIVED` / `IN_REVIEW`, but **allowed for `APPROVED`**. A manager can approve text, then upload a PDF/image, then publish. Attachments are not versioned in `knowledge_article_versions`. |
| **Impact** | Supporting files can reach published (and later RAG) state without appearing in the reviewed text snapshot. Increases chance of unintended sensitive file content entering AI context in 3C. |
| **Remediation** | Restrict uploads to `DRAFT` only, or force status back to `IN_REVIEW` / bump a content hash when attachments change after approval; include attachment metadata in version snapshots. |
| **Verification** | Verified by code inspection only |

### KB-R03 — Local storage root check is weak on Windows paths

| | |
| --- | --- |
| **Severity** | **Medium** |
| **Affected** | `src/server/storage/local-private.ts` (`resolveKey`) |
| **Evidence** | After resolving, containment uses `absolutePath.startsWith(ROOT)`. On Windows this can fail open for sibling paths that share a prefix (classic `attachments` vs `attachments2` class of bugs) and is sensitive to trailing separators / casing. Keys are further constrained by `/^[a-zA-Z0-9/_.-]+$/` and reject `..`, which reduces exploitability for attacker-controlled keys. Knowledge upload generates keys as `knowledge/{articleId}/{random}.{ext}` (cuid + hex), so **attacker-supplied storage keys are not the normal path**. |
| **Impact** | Low practical exploitability today for knowledge uploads; residual risk if any future caller passes a less constrained key or if ROOT normalisation differs. |
| **Remediation** | Compare with `path.resolve` + ensure `absolutePath === ROOT \|\| absolutePath.startsWith(ROOT + path.sep)` (and normalise case on Windows). |
| **Verification** | Verified by code inspection only |

### KB-R04 — `syncAccessCatalog` never revokes excess role permissions

| | |
| --- | --- |
| **Severity** | **Medium** |
| **Affected** | `src/server/access/sync.ts` |
| **Evidence** | Sync upserts permissions and **adds missing** template grants only. It does not remove grants that diverge from `ROLE_TEMPLATES` (e.g. a technician role that somehow received `knowledge.create`). |
| **Impact** | On long-lived databases, RBAC drift can leave privileges broader than the approved Phase 3 matrix even after catalogue corrections. |
| **Remediation** | For system roles, reconcile by removing non-template grants (carefully), or provide an audited admin “reset system role permissions” operation; verify live `role_permissions` against templates before 3C. |
| **Verification** | Verified by code inspection only; **Requires manual testing** of production-like role rows |

### KB-R05 — Author email exposed on readable articles

| | |
| --- | --- |
| **Severity** | **Low** |
| **Affected** | `knowledge-article-service.ts` `articleInclude.author`; detail page |
| **Evidence** | Author select includes `email`. Any caller who can `getKnowledgeArticle` (including employees on **published** articles) receives author email in the payload used by the page. |
| **Impact** | Minor personal-data exposure inside the organisation; if 3C serialises article objects naively into provider prompts, email could leave the tenancy. |
| **Remediation** | Omit email for `knowledge.read_published`-only readers; strip PII before provider calls in 3C. |
| **Verification** | Verified by code inspection only |

### KB-R06 — Content-Disposition uses original filename with minimal sanitisation

| | |
| --- | --- |
| **Severity** | **Low** |
| **Affected** | `src/app/api/knowledge/attachments/[id]/route.ts` |
| **Evidence** | `Content-Disposition: attachment; filename="${attachment.originalName.replaceAll('"', "")}"` — quotes stripped only. |
| **Impact** | Unusual filenames (CR/LF, path characters) could confuse clients or logs; limited given upload name is sliced to 180 chars and type-checked. |
| **Remediation** | Use a strict ASCII fallback filename / RFC 5987 `filename*`. |
| **Verification** | Verified by code inspection only |

### KB-R07 — No application-level rate limiting on KB read/feedback/upload

| | |
| --- | --- |
| **Severity** | **Low** (rises for 3C provider cost/abuse) |
| **Affected** | Knowledge services/actions; no KB-specific limiter |
| **Evidence** | No per-user throttle around `searchPublishedKnowledge`, feedback, or attachment upload in Phase 3 modules. |
| **Impact** | Bulk scraping of published KB; attachment spam; later amplified if each chat turn embeds/searches. |
| **Remediation** | Add per-user limits before 3C chat/embed endpoints; consider search throttling. |
| **Verification** | Verified by code inspection only |

### KB-R08 — `text/plain` acceptance relies partly on client-declared type

| | |
| --- | --- |
| **Severity** | **Low** |
| **Affected** | `knowledge-attachment-service.ts` `sniffMime` |
| **Evidence** | Magic bytes cover PNG/JPEG/WebP/PDF; plain text falls back when `fallback` is `text/plain`. |
| **Impact** | Polyglot / mislabeled text uploads possible within the 5 MB cap; lower risk than executable types (blocked). |
| **Remediation** | Optionally require UTF-8 printable ratio checks; keep executables rejected (already). |
| **Verification** | Verified by code inspection only |

### KB-R09 — Direct five-role browser URL matrix not executed in this review

| | |
| --- | --- |
| **Severity** | **Informational** (process gap) |
| **Affected** | `/knowledge/*` pages and actions |
| **Evidence** | Automated tests cover service-level denies for technician/employee/department head create/approve/publish and draft `getKnowledgeArticle`. Pages use `requirePagePermission` / `requireAnyPagePermission` plus service checks. This review did **not** manually sign in as all five roles and hit `/knowledge/categories`, `/knowledge/new`, `/knowledge/[draftId]`, etc. |
| **Impact** | Residual risk of UI/route edge cases (e.g. error vs redirect behaviour) not captured by unit tests. |
| **Remediation** | Manual checklist before 3C: each role × manage URLs × draft/published IDs. |
| **Verification** | **Requires manual testing** |

### KB-R10 — Positive: approved RBAC matrix encoded in catalogue and services

| | |
| --- | --- |
| **Severity** | **Informational** |
| **Affected** | `src/server/access/catalog.ts`; article/category/tag services; actions |
| **Evidence** | Only SYSTEM_ADMIN / IT_MANAGER templates receive manage permissions; TECHNICIAN/EMPLOYEE/DEPARTMENT_HEAD receive `knowledge.read_published` + `knowledge.feedback` (+ `ai.use` catalogue keys). Services call `assertPermission` / `assertCanReadArticle`. Actions call `requirePagePermission` then services. |
| **Impact** | Aligns with owner-approved policy; good baseline for 3C. |
| **Remediation** | Keep dual enforcement; address KB-R04 drift. |
| **Verification** | Verified and tested (phase3a RBAC cases) + code inspection |

### KB-R11 — Positive: workflow transitions enforced server-side

| | |
| --- | --- |
| **Severity** | **Informational** |
| **Affected** | `src/server/knowledge/workflow.ts`; `transitionArticle` |
| **Evidence** | Invalid transitions throw `AppError`. Tests expect publish-from-draft failure and reject-to-draft. UI workflow buttons are permission- and status-gated but not sole control. |
| **Impact** | Reduces risk of unauthorised publication via crafted form posts. |
| **Remediation** | None required for 3C start; keep tests. |
| **Verification** | Verified and tested + code inspection |

### KB-R12 — Positive: published-only search and archive exclusion

| | |
| --- | --- |
| **Severity** | **Informational** |
| **Affected** | `searchPublishedKnowledge`; `listArticlesForRetrievalIndex` where clause |
| **Evidence** | Both filter `status: "PUBLISHED"` and `deletedAt: null`. Archive removes from index helper and published search (tested). Draft get denied for employee/technician (tested). |
| **Impact** | Correct grounding boundary for RAG **if** 3C only uses these helpers and never queries drafts. |
| **Remediation** | Enforce in 3C orchestration; fix KB-R01 auth wrapper. |
| **Verification** | Verified and tested + code inspection |

### KB-R13 — Positive: attachment download re-checks article visibility

| | |
| --- | --- |
| **Severity** | **Informational** |
| **Affected** | `openKnowledgeAttachment`; API route |
| **Evidence** | Download requires session user, then `getKnowledgeArticle` (status-aware). Storage keys are random under `.data/attachments`, not under `public/`. Cache-Control `private, no-store`. Phase 3b test uploads as manager and opens as employee after publish. |
| **Impact** | Draft attachments should not download for readers who cannot view the article. |
| **Remediation** | Keep pattern for any future knowledge file APIs. |
| **Verification** | Verified and tested (happy path) + code inspection; draft-attachment denial **Requires manual testing** |

### KB-R14 — Positive: article body rendered as escaped React text

| | |
| --- | --- |
| **Severity** | **Informational** |
| **Affected** | `knowledge/[id]/page.tsx` `ArticleSection` |
| **Evidence** | Content is placed in `{body}` inside `<p>`, not `dangerouslySetInnerHTML`. |
| **Impact** | Stored XSS via article fields is mitigated by React escaping for normal HTML injection. |
| **Remediation** | Maintain no raw HTML rendering unless a sanitiser is added. |
| **Verification** | Verified by code inspection only |

### KB-R15 — Phase 3C data-exfiltration / oversharing surface

| | |
| --- | --- |
| **Severity** | **High** (conditional on 3C design choices) |
| **Affected** | Future chat/RAG; today: published articles + attachments + author fields |
| **Evidence** | Published articles include problem/solution text intended for staff. Attachments (PDF/images/text) are downloadable to any published reader. Index helper returns full text fields. `AI_ARCHITECTURE.md` / `AI_SECURITY.md` already require published-only retrieval and minimised provider payloads — **not yet implemented in runtime**. |
| **Impact** | If 3C sends full article bodies, attachment extracts, or author emails to external providers without redaction, organisational IT procedures and possibly sensitive attachments leave the controlled environment. |
| **Remediation** | Before enabling outbound AI: (1) published-only retrieval with auth; (2) strip PII; (3) optional exclude attachments from RAG v1; (4) no silent cross-provider fallback; (5) usage logging without secrets. |
| **Verification** | Verified by code inspection of current KB surface + approved AI docs; runtime AI **Not verified** (not built) |

### KB-R16 — Version/review integrity suitable for audit, not for attachment forensics

| | |
| --- | --- |
| **Severity** | **Low** |
| **Affected** | `knowledge_article_versions`, `knowledge_article_reviews` |
| **Evidence** | Content snapshots on create/update/transition; review rows with from/to status; UI shows versions/reviews only when `knowledge.read`. Attachments not in snapshots (see KB-R02). |
| **Impact** | Text review trail is strong; file trail is weaker. |
| **Remediation** | Snapshot attachment list (ids/names/hashes) on publish. |
| **Verification** | Verified by code inspection only; reject/review creation **Verified and tested** |

### KB-R17 — No new migration / Phase 1–2 schema rewrite observed in 3B

| | |
| --- | --- |
| **Severity** | **Informational** |
| **Affected** | `prisma/migrations/*` |
| **Evidence** | Phase 3B completion report and tree show UI/services/actions without a new migration folder beyond `20261128070000_phase3a_knowledge_base`. Prior migrations remain present. |
| **Impact** | Aligns with non-destructive rules; reduces regression risk from schema churn. |
| **Remediation** | Keep additive-only for 3C AI tables. |
| **Verification** | Verified by code inspection only |

---

## What was verified and tested (automated)

- Category seed presence; manager category/tag create; employee category create denied.
- Concurrent-safe `KB-YYYY-######` numbering; version rows on update.
- Invalid publish-from-draft; full submit→approve→publish; archive removes from published search and retrieval index helper; restore to draft clears publishedAt.
- Technician/employee/department head cannot create; technician/employee cannot approve/publish; draft get denied; published feedback allowed; feedback on draft rejected.
- Dashboard stats modes; knowledge attachment upload forbidden for employee; open after publish for employee.

## What was verified by code inspection only

- Dual Server Action + service permission checks.
- Storage key generation and regex/`..` guards.
- React text escaping on article body.
- Audit calls on mutations.
- Add-only sync behaviour.
- Index helper lacking actor.
- Post-approval attachment window.
- Author email in include.

## Not verified / requires manual testing

- Full browser walkthrough for all five roles against manage URLs and draft IDs.
- Draft attachment download denial via HTTP API as employee.
- Live database `role_permissions` drift vs templates on the owner’s long-running `helpdesk` DB.
- Production-like CSRF/origin behaviour under reverse proxy (relies on Next.js Server Action defaults + existing Phase 1 security posture).
- Any AI provider behaviour (not implemented).

---

## Final assessment

| Decision | **READY WITH CONDITIONS** |
| --- | --- |

### Conditions before / at start of Phase 3C

1. **Treat `listArticlesForRetrievalIndex` as privileged** — add an explicit auth/job boundary (KB-R01) before wiring RAG.  
2. **Close or accept the post-approval attachment gap** (KB-R02) before indexing file-derived content.  
3. **Run a five-role manual URL checklist** (KB-R09) and spot-check live role grants for drift (KB-R04).  
4. **Define outbound AI data policy in implementation** — published text only, strip author email/PII, decide whether attachments enter RAG v1 (KB-R15).  
5. **Harden storage path containment** when convenient (KB-R03); low urgency if keys remain server-generated.

### Not READY if

- Phase 3C intends to send draft/in-review content, unrestricted attachment binaries, or full user PII to external providers without the controls above.

---

## Confirmation

- No application source code was modified for this review.  
- No migrations were created or altered.  
- No database reset/truncate/data modification was performed for this review.  
- No dependencies were installed.  
- Phase 3C was not implemented.

**STOP — awaiting project owner approval before Phase 3C.**
