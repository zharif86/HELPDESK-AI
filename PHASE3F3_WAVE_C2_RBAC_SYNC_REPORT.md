# Phase 3F.3 Wave C.2 – Additive RBAC Permission Synchronisation Report

**Project:** AI IT Helpdesk  
**Authorisation:** Additive `tickets.read_queue` sync on development `helpdesk` only  
**Execution date/time:** 7 Dec 2026, approximately **08:38 +08** (local)

**Wave D and Wave E were not started.**  
**No production database was modified.**  
**No permissions were revoked.**  
**No user-role assignments changed.**  
**External AI was not enabled.**  
**No application source code was changed for this wave.**

Stopped for project-owner review. This report does not declare Wave C.2 approved.

---

## 1. Confirmed database identity

| Check | Result |
| --- | --- |
| `DATABASE_URL` path DB name | `helpdesk` |
| Host / port (credentials redacted) | `127.0.0.1:5433` |
| DB user | `helpdesk` |
| `current_database()` | **`helpdesk`** |
| Isolation check | `helpdesk_test` read before/after — **unchanged** |

Abort conditions for wrong DB were implemented; none triggered.

---

## 2. Pre-execution verification

### Catalogue

- `tickets.read_queue` exists in `PERMISSIONS` / `ROLE_TEMPLATES` for SYSTEM_ADMIN (via all permissions), IT_MANAGER, and TECHNICIAN.

### `syncAccessCatalog()` safety review

Inspected `src/server/access/sync.ts`:

- Upserts permission rows (metadata create/update).
- For existing system roles: `rolePermission.createMany(... skipDuplicates)` for **missing** template grants only.
- **No** `rolePermission.delete` / revoke path.

However, full `syncAccessCatalog()` also:

- Upserts **every** catalogue permission’s module/description.
- Rewrites every system role’s name/description/`isSystem`.

Wave C.2 required: *add only the missing `tickets.read_queue` grants* and *do not synchronise unrelated catalogue changes*. Importing `syncAccessCatalog` from a CLI script also fails under `server-only`.

**Decision:** execute a **narrower additive SQL transaction** that mirrors the verified grant-additive behaviour, limited to `tickets.read_queue` for the three target roles.

### Pre-execution permission snapshot (`helpdesk`)

| Role | Grant count | Had `tickets.read_queue`? |
| --- | --- | --- |
| SYSTEM_ADMIN | 42 | No |
| IT_MANAGER | 28 | No |
| TECHNICIAN | 14 | No |
| EMPLOYEE | 8 | No |
| DEPARTMENT_HEAD | 11 | No |

- Total system-role grants counted: **103**
- `permissions` row for `tickets.read_queue`: **absent** before sync
- User–role assignments: **6** rows (unchanged after)

---

## 3. Exact operation performed

1. Preflight: confirm URL + `current_database() = helpdesk`.  
2. Snapshot grants and `user_roles`.  
3. Read-only snapshot of `helpdesk_test` for isolation.  
4. `BEGIN` transaction on `helpdesk`:
   - `INSERT` permission `tickets.read_queue` if missing (module `Helpdesk`, catalogue description).
   - For each of SYSTEM_ADMIN, IT_MANAGER, TECHNICIAN: `INSERT` into `role_permissions` if the pair is missing (`ON CONFLICT DO NOTHING`).
5. `COMMIT`  
6. Post snapshot + `helpdesk_test` isolation re-check.  
7. Idempotent re-run: **0** further adds.

Script: `scripts/wave-c2-rbac-sync.mjs`

---

## 4. Roles and permissions added

| Role | Permission added |
| --- | --- |
| SYSTEM_ADMIN | `tickets.read_queue` |
| IT_MANAGER | `tickets.read_queue` |
| TECHNICIAN | `tickets.read_queue` |

Permission catalogue row created on `helpdesk` (was missing).

---

## 5. Before-and-after comparison

| Metric | Before | After |
| --- | --- | --- |
| Total grants (5 system roles) | 103 | **106** |
| SYSTEM_ADMIN grants | 42 | **43** |
| IT_MANAGER grants | 28 | **29** |
| TECHNICIAN grants | 14 | **15** |
| EMPLOYEE grants | 8 | 8 |
| DEPARTMENT_HEAD grants | 11 | 11 |
| SYSTEM_ADMIN has queue perm | false | **true** |
| IT_MANAGER has queue perm | false | **true** |
| TECHNICIAN has queue perm | false | **true** |
| EMPLOYEE has queue perm | false | false |
| DEPARTMENT_HEAD has queue perm | false | false |
| User–role assignment count | 6 | 6 |

### Exact grant diff

**Added:**

- `{ role: "SYSTEM_ADMIN", permission: "tickets.read_queue" }`
- `{ role: "IT_MANAGER", permission: "tickets.read_queue" }`
- `{ role: "TECHNICIAN", permission: "tickets.read_queue" }`

**Removed:** *(none)*

---

## 6. Confirmations

| Requirement | Confirmed |
| --- | --- |
| No permissions revoked | Yes (`removed: []`) |
| EMPLOYEE / DEPARTMENT_HEAD unchanged | Yes |
| No user-role assignment changes | Yes |
| `helpdesk_test` unmodified | Yes |
| No production DB modified | Yes (only local `helpdesk` on `127.0.0.1:5433`) |
| No DB reset / truncate / drop | Yes |
| No Prisma migrations | Yes |
| No dependency / audit maintenance | Yes |
| Idempotent second run | Yes (`added: []`) |

---

## 7. Test and validation results

| Validation | Result |
| --- | --- |
| Preflight DB identity gate | Pass |
| Post-sync target roles have `tickets.read_queue` | Pass |
| Non-target roles unchanged | Pass |
| User roles unchanged | Pass |
| `helpdesk_test` isolation | Pass |
| Idempotent re-execution | Pass |

Full Vitest was **not** re-run in this wave to avoid unrelated churn; Wave C.2 did not change application source. Targeted operational validation above was executed against the live `helpdesk` database.

---

## 8. Deviations, warnings, unresolved issues

1. **Deviation from calling `syncAccessCatalog()` directly:** CLI import blocked by `server-only`; full sync would also rewrite unrelated permission/role metadata. Wave C.2 used an equivalent **grant-additive, permission-scoped** SQL transaction instead.  
2. No unresolved failures.  
3. Owner may later choose to run full add-only `syncAccessCatalog()` via an approved server/bootstrap path if broader catalogue metadata refresh is desired — **not done here**.

---

## 9. Stop

Wave C.2 additive synchronisation is complete and documented.  
**No Wave D / Wave E work started.** Waiting for project-owner review.
