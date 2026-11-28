/**
 * Read-only: compare live role_permissions to ROLE_TEMPLATES.
 * Does not revoke or insert grants. Safe for helpdesk + helpdesk_test.
 */
import pg from "pg";
import { ROLE_TEMPLATES, type RoleKey } from "../src/server/access/catalog";

const databases = [
  { label: "helpdesk", url: "postgresql://helpdesk:helpdesk@127.0.0.1:5433/helpdesk" },
  { label: "helpdesk_test", url: "postgresql://helpdesk:helpdesk@127.0.0.1:5433/helpdesk_test" },
];

const SYSTEM_ROLES = Object.keys(ROLE_TEMPLATES) as RoleKey[];

async function dump(url: string) {
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`=== ${url.split("/").pop()}: UNAVAILABLE (${message})`);
    return null;
  }

  const roles = await client.query<{ role_key: string; perm_key: string }>(
    `SELECT r.key AS role_key, p.key AS perm_key
     FROM roles r
     JOIN role_permissions rp ON rp.role_id = r.id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE r.key = ANY($1::text[])
     ORDER BY r.key, p.key`,
    [SYSTEM_ROLES],
  );

  const by = Object.fromEntries(SYSTEM_ROLES.map((key) => [key, [] as string[]])) as Record<
    RoleKey,
    string[]
  >;
  for (const row of roles.rows) {
    by[row.role_key as RoleKey]?.push(row.perm_key);
  }
  await client.end();
  return by;
}

const results: Record<string, Record<RoleKey, string[]> | null> = {};

for (const db of databases) {
  const by = await dump(db.url);
  results[db.label] = by;
  if (!by) continue;
  const total = Object.values(by).reduce((n, list) => n + list.length, 0);
  console.log(`=== ${db.label}: ${total} system-role grants`);
  for (const key of SYSTEM_ROLES) {
    const held = new Set(by[key]);
    const expected = new Set(ROLE_TEMPLATES[key].permissions);
    const missing = [...expected].filter((p) => !held.has(p)).sort();
    const excess = [...held].filter((p) => !expected.has(p as never)).sort();
    if (missing.length || excess.length) {
      console.log(`  DRIFT ${key}`);
      if (missing.length) console.log(`    missing (${missing.length}): ${missing.join(", ")}`);
      if (excess.length) console.log(`    excess (${excess.length}): ${excess.join(", ")}`);
    } else {
      console.log(`  OK ${key} (${held.size} grants match ROLE_TEMPLATES)`);
    }
  }
}

if (results.helpdesk && results.helpdesk_test) {
  console.log("=== helpdesk vs helpdesk_test set equality");
  for (const key of SYSTEM_ROLES) {
    const sa = new Set(results.helpdesk[key]);
    const sb = new Set(results.helpdesk_test[key]);
    const onlyA = [...sa].filter((x) => !sb.has(x));
    const onlyB = [...sb].filter((x) => !sa.has(x));
    if (onlyA.length || onlyB.length) {
      console.log(
        `  DRIFT between DBs for ${key}: only helpdesk=${onlyA.join(",") || "-"} only test=${onlyB.join(",") || "-"}`,
      );
    } else {
      console.log(`  ${key}: identical grant sets`);
    }
  }
}
