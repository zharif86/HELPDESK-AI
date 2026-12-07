/**
 * Wave C.1 read-only RBAC reconciliation snapshot.
 * Does not modify grants, roles, or users.
 */
import pg from "pg";
import { createRequire } from "node:module";

// Load TypeScript catalogue via tsx runtime when this file is executed with npx tsx.
const { ROLE_TEMPLATES, PERMISSIONS } = await import("../src/server/access/catalog.ts");

async function inspect(dbName) {
  const client = new pg.Client({
    connectionString: `postgresql://helpdesk:helpdesk@127.0.0.1:5433/${dbName}`,
  });
  await client.connect();

  const permissions = await client.query(`SELECT key FROM permissions ORDER BY key`);
  const roles = await client.query(`SELECT id, key, name, is_system FROM roles ORDER BY key`);
  const grants = await client.query(
    `SELECT r.key AS role_key, r.is_system, p.key AS permission_key
     FROM role_permissions rp
     JOIN roles r ON r.id = rp.role_id
     JOIN permissions p ON p.id = rp.permission_id
     ORDER BY r.key, p.key`,
  );
  const customUsers = await client.query(
    `SELECT r.key AS role_key, COUNT(DISTINCT ur.user_id)::int AS user_count
     FROM roles r
     LEFT JOIN user_roles ur ON ur.role_id = r.id
     WHERE r.is_system = false
     GROUP BY r.key
     ORDER BY r.key`,
  );
  await client.end();

  const catalogSet = new Set(Object.keys(PERMISSIONS));
  const dbKeys = permissions.rows.map((row) => row.key);
  const heldByRole = new Map();
  for (const row of grants.rows) {
    const set = heldByRole.get(row.role_key) ?? new Set();
    set.add(row.permission_key);
    heldByRole.set(row.role_key, set);
  }

  const systemDrift = Object.entries(ROLE_TEMPLATES).map(([roleKey, template]) => {
    const expected = new Set(template.permissions);
    const held = heldByRole.get(roleKey) ?? new Set();
    return {
      roleKey,
      grantCount: held.size,
      missingKeys: [...expected].filter((key) => !held.has(key)).sort(),
      excessKeys: [...held].filter((key) => !expected.has(key)).sort(),
    };
  });

  const customRoles = roles.rows
    .filter((role) => !role.is_system)
    .map((role) => ({
      roleKey: role.key,
      name: role.name,
      grantCount: (heldByRole.get(role.key) ?? new Set()).size,
      grants: [...(heldByRole.get(role.key) ?? new Set())].sort(),
      userCount: customUsers.rows.find((row) => row.role_key === role.key)?.user_count ?? 0,
    }));

  return {
    db: dbName,
    permissionCount: dbKeys.length,
    roleCount: roles.rows.length,
    grantCount: grants.rows.length,
    unknownInDb: dbKeys.filter((key) => !catalogSet.has(key)),
    missingInDb: Object.keys(PERMISSIONS).filter((key) => !dbKeys.includes(key)),
    systemDrift,
    customRoles,
    roles: roles.rows.map((role) => ({
      key: role.key,
      name: role.name,
      isSystem: role.is_system,
    })),
  };
}

const helpdesk = await inspect("helpdesk");
const helpdeskTest = await inspect("helpdesk_test");

const report = {
  generatedAt: new Date().toISOString(),
  catalogPermissionCount: Object.keys(PERMISSIONS).length,
  helpdesk,
  helpdeskTest,
  differences: {
    unknownOnlyInHelpdesk: helpdesk.unknownInDb.filter(
      (key) => !helpdeskTest.unknownInDb.includes(key),
    ),
    unknownOnlyInTest: helpdeskTest.unknownInDb.filter(
      (key) => !helpdesk.unknownInDb.includes(key),
    ),
    missingOnlyInHelpdesk: helpdesk.missingInDb.filter(
      (key) => !helpdeskTest.missingInDb.includes(key),
    ),
    missingOnlyInTest: helpdeskTest.missingInDb.filter(
      (key) => !helpdesk.missingInDb.includes(key),
    ),
    driftDiff: systemDriftDiff(helpdesk.systemDrift, helpdeskTest.systemDrift),
  },
};

function systemDriftDiff(a, b) {
  return a.map((row) => {
    const other = b.find((item) => item.roleKey === row.roleKey);
    return {
      roleKey: row.roleKey,
      helpdeskMissing: row.missingKeys,
      testMissing: other?.missingKeys ?? [],
      helpdeskExcess: row.excessKeys,
      testExcess: other?.excessKeys ?? [],
    };
  });
}

console.log(JSON.stringify(report, null, 2));
void createRequire;
