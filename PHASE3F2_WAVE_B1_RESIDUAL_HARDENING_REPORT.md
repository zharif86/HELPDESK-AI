# Phase 3F.2 Wave B.1 – Residual Hardening Report

**Project:** AI IT Helpdesk  
**Authorisation:** Wave B.1 residual items only (B5 lifecycle, B4 concurrency, B3 browser CSP)  
**Date:** 2 Dec 2026  

**Wave C, D and E were not started.**  
**External AI remains disabled** (`AI_ALLOW_EXTERNAL_PROVIDERS` unset / false; assistant UI showed `Provider: Disabled`).

---

## 1. B5 — Parent deletion lifecycle

### Pre-fix finding (confirmed)

Hard deletion of a ticket or knowledge article removed attachment **rows** via Prisma `onDelete: Cascade` without removing physical files under the private attachment root, leaving disk orphans.

### Parent deletion paths identified

| Path | Mechanism | Physical files |
| --- | --- | --- |
| `purgeTicketWithAttachments` (`src/server/storage/attachment-cleanup.ts`) | Explicit SYSTEM_ADMIN purge → `prisma.ticket.delete` → CASCADE on `ticket_attachments` | Cleanup after DB delete |
| `purgeKnowledgeArticleWithAttachments` (same module) | Explicit SYSTEM_ADMIN purge → `prisma.knowledgeArticle.delete` → CASCADE on knowledge attachments | Cleanup after DB delete |
| Soft-delete / archive of KB articles | Sets `deletedAt` / status; does **not** hard-delete parent | Files retained (by design) |
| Single-attachment delete services | Explicit service delete + storage `remove` (Wave B) | Already cleaned when DB row removed first-or-compensating |
| Raw / future `prisma.ticket.delete` without purge helper | CASCADE rows only | Would still orphan unless callers use purge helpers |

No public UI route was added for hard purge in this wave (no automatic permission catalog changes). Purge APIs are service-layer, SYSTEM_ADMIN-gated.

### Design chosen

1. Snapshot `storageKey` values **before** parent delete.  
2. Delete parent (CASCADE removes attachment records).  
3. For each key: if any live ticket/KB attachment row still references it → **skip**; else `storage.remove(key)`.  
4. On filesystem failure → insert durable `attachment_cleanup_jobs` (`PENDING`) for retry.  
5. Never remove a file while a DB row still references it.  
6. On DB delete failure → throw; files and attachment rows remain.  
7. Path containment remains in `local-private` storage `remove` / open.  
8. **No** bulk wipe of pre-existing orphans (Wave B orphan report remains dry-run).

### Migration impact (additive)

`prisma/migrations/20261202100000_phase3f2_wave_b1_attachment_cleanup`

- Enum `AttachmentCleanupStatus` (`PENDING` | `DONE` | `FAILED`)
- Table `attachment_cleanup_jobs` with indexes on `(status, created_at)` and `storage_key`
- Applied to `helpdesk` (and test DB earlier in Wave B.1); `prisma migrate status` → **up to date**
- No edits to previously applied migrations; no database reset

---

## 2. B4 — Rate limiter concurrency

### Analysis

Prior durable limiter risked lost updates under concurrent `check()` calls if count were read-modify-written in separate statements. Wave B.1 uses a single PostgreSQL atomic upsert:

```sql
INSERT INTO rate_limit_buckets (...)
ON CONFLICT ("key") DO UPDATE
SET count = CASE WHEN reset_at <= NOW() THEN 1 ELSE count + 1 END,
    reset_at = CASE WHEN reset_at <= NOW() THEN NOW() + interval ELSE reset_at END
RETURNING count, reset_at
```

- `reset_at` is computed in SQL (`NOW() + N seconds`) to avoid JS Date timezone skew.  
- Window / limit behaviour unchanged.  
- Email-based keys preserved; IP limiting only when a **trusted** IP is supplied (`TRUST_PROXY` + resolved client IP) — arbitrary `X-Forwarded-For` is not trusted alone.  
- **PostgreSQL unavailable:** catch → warn `rate_limit.db_fallback` → in-memory `FixedWindowLimiter` for that process (best-effort; not cross-instance). No Redis.

### Concurrency evidence

`tests/phase3f2-wave-b1-residual.test.ts` — 40 parallel `check()` against limit 20:

| Metric | Result |
| --- | --- |
| Allowed | 20 |
| Denied | 20 |
| Store | all `db` |
| Final bucket `count` | 40 |

Lost-update undercounting would allow more than 20; that did not occur.

---

## 3. B3 — Browser CSP verification

**Mode:** `Content-Security-Policy-Report-Only` only — **enforcement not enabled**. Policy not broadened.

### Method

Cursor IDE browser + CDP on running app (`http://127.0.0.1:3000`):

- Confirmed response header `Content-Security-Policy-Report-Only` (no enforcing `Content-Security-Policy`).
- Installed `securitypolicyviolation` collector (sessionStorage + `Page.addScriptToEvaluateOnNewDocument`).
- Exercised workflows as `admin@helpdesk.local`.

### Workflows exercised

| Workflow | Result |
| --- | --- |
| Login | Success → `/dashboard` |
| Dashboard | Loaded metrics / recent tickets |
| Ticket management | `/tickets`, ticket detail INC-2026-000001 |
| Knowledge Base | `/knowledge`, article KB-2026-000001 |
| AI Assistant | `/ai-assistant`; new conversation; **Provider: Disabled** (no external AI call) |
| Attachment upload | Programmatic file input + form submit → `csp-probe.txt` listed |
| Attachment download | `GET /api/tickets/attachments/...` → 200, `Content-Disposition` attachment, body 22 bytes; Report-Only CSP header present |
| Logout | Returned to `/login` |

### Violations

| Category | Finding |
| --- | --- |
| Confirmed violations | **None** observed (`securitypolicyviolation` log count = 0 across the crawl) |
| Expected framework-related exceptions | Policy intentionally allows `script-src 'unsafe-inline' 'unsafe-eval'` and `style-src 'unsafe-inline'` for Next.js / Tailwind (documented in `security-headers.ts`). These are allowances, not Report-Only hits. |
| Could not fully verify | Continuous DevTools CSP panel export / `report-uri` endpoint (none configured). Native OS file-picker path not used (CDP filesystem file-input denied); upload verified via in-page DataTransfer + server action instead. Chat message send against a live external provider was not attempted (kill-switch / disabled provider). |

CSP was **not** weakened to clear reports.

---

## 4. Files changed (Wave B.1 focus)

| File | Role |
| --- | --- |
| `src/server/storage/attachment-cleanup.ts` | Purge helpers, cleanup, retry queue |
| `src/server/auth/durable-rate-limit.ts` | Atomic upsert + SQL `reset_at` + DB fallback |
| `prisma/schema.prisma` | `AttachmentCleanupJob` model + enum |
| `prisma/migrations/20261202100000_phase3f2_wave_b1_attachment_cleanup/` | Additive migration |
| `tests/phase3f2-wave-b1-residual.test.ts` | B4 concurrency + B5 lifecycle tests |
| `PHASE3F2_WAVE_B1_RESIDUAL_HARDENING_REPORT.md` | This report |

Related Wave B artefacts already present (CSP headers, Content-Disposition, orphan report, Wave B migration) were preserved; not re-scoped into Wave C+.

---

## 5. Migration impact

| Item | Status |
| --- | --- |
| Additive migration only | Yes |
| Applied migrations edited | No |
| Database reset | No |
| Permission catalog auto-changes | No |
| Bulk orphan file deletion | No |

---

## 6. Tests executed and results

| Suite / check | Result |
| --- | --- |
| `tests/phase3f2-wave-b1-residual.test.ts` | Pass (B4 + B5 cases) |
| `tests/phase3f2-wave-b1-content-disposition.test.ts` + `tests/phase3f2-wave-b.test.ts` | Pass (22/22 with residual file) |
| Full Vitest | **112/112 passed** (18 files) |
| `tsc --noEmit` | Pass |
| `npm run lint` | Pass |
| `prisma validate` | Pass |
| `prisma migrate status` | Database schema up to date (10 migrations) |

B5 coverage includes: parent purge with attachments; successful physical cleanup; physical remove failure → queue; DB delete failure keeps files; referenced-key skip; cleanup retry; path-containment helper still true for root containment; non-admin purge forbidden.

---

## 7. Remaining limitations

1. Hard purge is service-layer only (SYSTEM_ADMIN); no end-user UI / HTTP route in this wave.  
2. Cleanup retry is callable via `retryAttachmentCleanupJobs` — no scheduled worker/cron wired yet.  
3. Pre-existing disk orphans are **not** bulk-deleted (report-only tooling from Wave B remains).  
4. Storage-key uniqueness normally prevents true multi-row shared keys; skip-referenced logic is still enforced before every remove.  
5. Rate-limit DB outage falls back to per-process memory (documented).  
6. CSP remains Report-Only with Next-compatible `'unsafe-inline'` / `'unsafe-eval'`; enforce mode deferred.  
7. No `report-uri` / report collector endpoint for CSP telemetry.

---

## 8. Explicit confirmations

- **Wave C, D and E were not started.**  
- **External AI remains disabled** (`AI_ALLOW_EXTERNAL_PROVIDERS` not enabled; assistant provider disabled during browser check).  
- **No database reset; no edits to applied migrations; no automatic permission changes; no bulk orphan deletion.**

---

## 9. Status for owner review

Wave B.1 residual hardening for **B5**, **B4**, and **B3** is complete and ready for project-owner review. Stopped here pending acceptance.
