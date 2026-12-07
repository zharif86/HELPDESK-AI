/**
 * Wave C.2 — additive grants of tickets.read_queue on development database helpdesk.
 *
 * syncAccessCatalog() was inspected and is grant-additive (createMany + skipDuplicates,
 * no role_permission deletes). It also upserts metadata for every catalogue permission
 * and rewrites system role name/description. Wave C.2 therefore applies a narrower
 * additive transaction limited to tickets.read_queue only, matching ROLE_TEMPLATES.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import pg from "pg";

function cuidLike() {
  // Prisma @default(cuid()) — use a compact unique id compatible with Text PKs.
  return `c${Date.now().toString(36)}${randomBytes(8).toString("hex")}`;
}

const url = process.env.DATABASE_URL ?? "";
const parsed = new URL(url.replace(/^postgresql:/, "http:"));
const dbName = parsed.pathname.replace(/^\//, "");
const host = parsed.hostname;
const port = parsed.port || "5432";

const TARGET_ROLES = ["SYSTEM_ADMIN", "IT_MANAGER", "TECHNICIAN"];
const UNCHANGED_ROLES = ["EMPLOYEE", "DEPARTMENT_HEAD"];
const PERMISSION_KEY = "tickets.read_queue";
const PERMISSION_MODULE = "Helpdesk";
const PERMISSION_DESCRIPTION =
  "View assigned tickets and the unassigned technician queue";

console.log(
  JSON.stringify(
    { phase: "preflight-env", host, port, databaseFromUrl: dbName, user: parsed.username },
    null,
    2,
  ),
);

if (dbName !== "helpdesk") {
  console.error("ABORT: DATABASE_URL does not target helpdesk.");
  process.exit(2);
}

const client = new pg.Client({ connectionString: url });
await client.connect();

const identity = await client.query(
  `SELECT current_database() AS database,
          inet_server_addr()::text AS server_addr,
          inet_server_port() AS server_port,
          current_user AS db_user`,
);
console.log(JSON.stringify({ phase: "preflight-db", ...identity.rows[0] }, null, 2));
if (identity.rows[0].database !== "helpdesk") {
  console.error("ABORT: current_database() is not helpdesk.");
  await client.end();
  process.exit(2);
}

async function snapshot(label) {
  const roles = await client.query(
    `SELECT key, name, is_system
     FROM roles
     WHERE key = ANY($1::text[])
     ORDER BY key`,
    [["SYSTEM_ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE", "DEPARTMENT_HEAD"]],
  );
  if (roles.rowCount !== 5) {
    throw new Error(`Unexpected system role count: ${roles.rowCount}`);
  }
  const grants = await client.query(
    `SELECT r.key AS role_key, p.key AS permission_key
     FROM role_permissions rp
     JOIN roles r ON r.id = rp.role_id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE r.key = ANY($1::text[])
     ORDER BY r.key, p.key`,
    [["SYSTEM_ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE", "DEPARTMENT_HEAD"]],
  );
  const userRoles = await client.query(
    `SELECT ur.user_id, r.key AS role_key
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     ORDER BY ur.user_id, r.key`,
  );
  const perm = await client.query(`SELECT id, key, module, description FROM permissions WHERE key = $1`, [
    PERMISSION_KEY,
  ]);
  const byRole = {};
  for (const row of grants.rows) {
    byRole[row.role_key] ??= [];
    byRole[row.role_key].push(row.permission_key);
  }
  const counts = Object.fromEntries(Object.entries(byRole).map(([role, list]) => [role, list.length]));
  const hasQueue = Object.fromEntries(
    ["SYSTEM_ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE", "DEPARTMENT_HEAD"].map((role) => [
      role,
      (byRole[role] ?? []).includes(PERMISSION_KEY),
    ]),
  );
  return {
    label,
    at: new Date().toISOString(),
    roles: roles.rows,
    permissionTicketsReadQueue: perm.rows[0] ?? null,
    grantCountTotal: grants.rowCount,
    countsByRole: counts,
    hasTicketsReadQueue: hasQueue,
    grantsByRole: byRole,
    userRoleAssignments: userRoles.rows,
    userRoleCount: userRoles.rowCount,
  };
}

const before = await snapshot("before");
console.log(JSON.stringify({ phase: "snapshot-before", before }, null, 2));

for (const key of TARGET_ROLES) {
  if (!before.grantsByRole[key]) {
    console.error(`ABORT: unexpected missing role grants for ${key}`);
    await client.end();
    process.exit(2);
  }
}

// helpdesk_test untouched check (read-only)
const testClient = new pg.Client({
  connectionString: url.replace(/\/helpdesk(\?|$)/, "/helpdesk_test$1"),
});
await testClient.connect();
const testDb = await testClient.query(`SELECT current_database() AS database`);
const testBefore = await testClient.query(
  `SELECT r.key AS role_key, COUNT(*)::int AS grant_count,
          BOOL_OR(p.key = $1) AS has_queue
   FROM role_permissions rp
   JOIN roles r ON r.id = rp.role_id
   JOIN permissions p ON p.id = rp.permission_id
   WHERE r.key = ANY($2::text[])
   GROUP BY r.key
   ORDER BY r.key`,
  [PERMISSION_KEY, ["SYSTEM_ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE", "DEPARTMENT_HEAD"]],
);
const testUserRolesBefore = await testClient.query(`SELECT COUNT(*)::int AS count FROM user_roles`);
await testClient.end();
console.log(
  JSON.stringify(
    {
      phase: "preflight-test-db-readonly",
      database: testDb.rows[0].database,
      roleGrants: testBefore.rows,
      userRoleCount: testUserRolesBefore.rows[0].count,
    },
    null,
    2,
  ),
);
if (testDb.rows[0].database !== "helpdesk_test") {
  console.error("ABORT: could not positively identify helpdesk_test for isolation check.");
  await client.end();
  process.exit(2);
}

await client.query("BEGIN");
try {
  let permissionId = before.permissionTicketsReadQueue?.id ?? null;
  if (!permissionId) {
    permissionId = cuidLike();
    await client.query(
      `INSERT INTO permissions (id, key, module, description, created_at, updated_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW())
       ON CONFLICT (key) DO UPDATE SET key = EXCLUDED.key
       RETURNING id`,
      [permissionId, PERMISSION_KEY, PERMISSION_MODULE, PERMISSION_DESCRIPTION],
    );
    const fetched = await client.query(`SELECT id FROM permissions WHERE key = $1`, [PERMISSION_KEY]);
    permissionId = fetched.rows[0].id;
  }

  const added = [];
  for (const roleKey of TARGET_ROLES) {
    const role = await client.query(`SELECT id FROM roles WHERE key = $1`, [roleKey]);
    if (role.rowCount !== 1) throw new Error(`Role not found: ${roleKey}`);
    const roleId = role.rows[0].id;
    const existing = await client.query(
      `SELECT 1 FROM role_permissions WHERE role_id = $1 AND permission_id = $2`,
      [roleId, permissionId],
    );
    if (existing.rowCount === 0) {
      await client.query(
        `INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [roleId, permissionId],
      );
      added.push({ role: roleKey, permission: PERMISSION_KEY });
    }
  }
  await client.query("COMMIT");
  console.log(JSON.stringify({ phase: "execution", operation: "additive-sql-transaction", added }, null, 2));
} catch (error) {
  await client.query("ROLLBACK");
  console.error("ABORT: transaction rolled back.", error);
  await client.end();
  process.exit(3);
}

const after = await snapshot("after");
console.log(JSON.stringify({ phase: "snapshot-after", after }, null, 2));

const testClient2 = new pg.Client({
  connectionString: url.replace(/\/helpdesk(\?|$)/, "/helpdesk_test$1"),
});
await testClient2.connect();
const testAfter = await testClient2.query(
  `SELECT r.key AS role_key, COUNT(*)::int AS grant_count,
          BOOL_OR(p.key = $1) AS has_queue
   FROM role_permissions rp
   JOIN roles r ON r.id = rp.role_id
   JOIN permissions p ON p.id = rp.permission_id
   WHERE r.key = ANY($2::text[])
   GROUP BY r.key
   ORDER BY r.key`,
  [PERMISSION_KEY, ["SYSTEM_ADMIN", "IT_MANAGER", "TECHNICIAN", "EMPLOYEE", "DEPARTMENT_HEAD"]],
);
const testUserRolesAfter = await testClient2.query(`SELECT COUNT(*)::int AS count FROM user_roles`);
await testClient2.end();

await client.end();

function diffGrants(beforeSnap, afterSnap) {
  const added = [];
  const removed = [];
  for (const role of Object.keys({ ...beforeSnap.grantsByRole, ...afterSnap.grantsByRole })) {
    const beforeSet = new Set(beforeSnap.grantsByRole[role] ?? []);
    const afterSet = new Set(afterSnap.grantsByRole[role] ?? []);
    for (const key of afterSet) if (!beforeSet.has(key)) added.push({ role, permission: key });
    for (const key of beforeSet) if (!afterSet.has(key)) removed.push({ role, permission: key });
  }
  return { added, removed };
}

const grantDiff = diffGrants(before, after);
const summary = {
  phase: "result",
  database: "helpdesk",
  host,
  port,
  grantDiff,
  userRolesUnchanged:
    JSON.stringify(before.userRoleAssignments) === JSON.stringify(after.userRoleAssignments),
  employeeUnchanged:
    JSON.stringify(before.grantsByRole.EMPLOYEE) === JSON.stringify(after.grantsByRole.EMPLOYEE),
  departmentHeadUnchanged:
    JSON.stringify(before.grantsByRole.DEPARTMENT_HEAD) ===
    JSON.stringify(after.grantsByRole.DEPARTMENT_HEAD),
  helpdeskTestUnchanged:
    JSON.stringify(testBefore.rows) === JSON.stringify(testAfter.rows) &&
    testUserRolesBefore.rows[0].count === testUserRolesAfter.rows[0].count,
  beforeCounts: before.countsByRole,
  afterCounts: after.countsByRole,
  beforeHasQueue: before.hasTicketsReadQueue,
  afterHasQueue: after.hasTicketsReadQueue,
  beforeGrantTotal: before.grantCountTotal,
  afterGrantTotal: after.grantCountTotal,
  unchangedRoles: UNCHANGED_ROLES,
};

console.log(JSON.stringify(summary, null, 2));

let failed = false;
if (grantDiff.removed.length > 0) {
  console.error("FAILURE: grants were removed.");
  failed = true;
}
if (
  !after.hasTicketsReadQueue.SYSTEM_ADMIN ||
  !after.hasTicketsReadQueue.IT_MANAGER ||
  !after.hasTicketsReadQueue.TECHNICIAN
) {
  console.error("FAILURE: target roles missing tickets.read_queue.");
  failed = true;
}
if (after.hasTicketsReadQueue.EMPLOYEE || after.hasTicketsReadQueue.DEPARTMENT_HEAD) {
  console.error("FAILURE: unexpected tickets.read_queue on EMPLOYEE/DEPARTMENT_HEAD.");
  failed = true;
}
if (!summary.userRolesUnchanged) {
  console.error("FAILURE: user-role assignments changed.");
  failed = true;
}
if (!summary.helpdeskTestUnchanged) {
  console.error("FAILURE: helpdesk_test was modified.");
  failed = true;
}
if (failed) process.exit(3);
console.log(JSON.stringify({ phase: "success" }, null, 2));
