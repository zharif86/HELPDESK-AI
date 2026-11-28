import "server-only";

import { ROLE_TEMPLATES, type RoleKey } from "@/server/access/catalog";
import { prisma } from "@/server/db";

export type RolePermissionDrift = {
  roleKey: RoleKey;
  missingKeys: string[];
  excessKeys: string[];
};

/**
 * Compare system role grants in the database to ROLE_TEMPLATES.
 * Read-only — does not revoke or insert permissions.
 */
export async function inspectSystemRolePermissionDrift(): Promise<RolePermissionDrift[]> {
  const roleKeys = Object.keys(ROLE_TEMPLATES) as RoleKey[];
  const roles = await prisma.role.findMany({
    where: { key: { in: roleKeys } },
    include: { permissions: { include: { permission: { select: { key: true } } } } },
  });
  const byKey = new Map(roles.map((role) => [role.key, role]));

  return roleKeys.map((roleKey) => {
    const template = new Set(ROLE_TEMPLATES[roleKey].permissions);
    const held = new Set(
      (byKey.get(roleKey)?.permissions ?? []).map((grant) => grant.permission.key),
    );
    return {
      roleKey,
      missingKeys: [...template].filter((key) => !held.has(key)).sort(),
      excessKeys: [...held].filter((key) => !template.has(key as never)).sort(),
    };
  });
}

/**
 * Proposed safe reconciliation plan (not executed).
 * Owner approval required before any revoke/apply operation in a future admin tool.
 */
export async function proposeSystemRolePermissionReconciliation() {
  const drift = await inspectSystemRolePermissionDrift();
  return {
    policy:
      "Additive sync remains the default. Excess grants on system roles should only be removed after explicit owner approval, with audit rows per role.",
    steps: [
      "1. Run inspectSystemRolePermissionDrift() and retain the report.",
      "2. Confirm each excessKeys entry is unintended (not a deliberate custom grant).",
      "3. Apply removals only for isSystem roles, inside a transaction, writing audit action role.permissions.reconciled.",
      "4. Re-run inspect and syncAccessCatalog to confirm missingKeys are empty and excessKeys cleared.",
    ],
    drift,
  };
}
