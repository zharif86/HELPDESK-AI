import "server-only";

import { PERMISSIONS, ROLE_TEMPLATES, type RoleKey } from "@/server/access/catalog";
import { prisma } from "@/server/db";

export type RolePermissionDrift = {
  roleKey: RoleKey;
  missingKeys: string[];
  excessKeys: string[];
};

export type PermissionRemovalImpact = {
  roleKey: RoleKey;
  permissionKey: string;
  description: string;
  impact: string;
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

function impactForRemoval(roleKey: RoleKey, permissionKey: string): string {
  const meta = PERMISSIONS[permissionKey as keyof typeof PERMISSIONS];
  const label = meta?.description ?? permissionKey;
  if (permissionKey.startsWith("tickets.")) {
    return `Removing ${permissionKey} from ${roleKey} would revoke Helpdesk capability: ${label}. Existing open tickets would remain, but new actions requiring this grant would fail.`;
  }
  if (permissionKey.startsWith("knowledge.")) {
    return `Removing ${permissionKey} from ${roleKey} would revoke Knowledge Base capability: ${label}.`;
  }
  if (permissionKey.startsWith("ai.")) {
    return `Removing ${permissionKey} from ${roleKey} would revoke AI capability: ${label}.`;
  }
  if (permissionKey.startsWith("departments.") || permissionKey.startsWith("locations.")) {
    return `Removing ${permissionKey} from ${roleKey} would narrow organisation directory access: ${label}.`;
  }
  return `Removing ${permissionKey} from ${roleKey} would revoke: ${label}. Confirm this was not a deliberate custom grant.`;
}

/**
 * Proposed safe reconciliation plan (not executed).
 * Owner approval required before any revoke/apply operation.
 */
export async function proposeSystemRolePermissionReconciliation() {
  const drift = await inspectSystemRolePermissionDrift();
  const proposedRemovals: PermissionRemovalImpact[] = [];
  for (const row of drift) {
    for (const permissionKey of row.excessKeys) {
      proposedRemovals.push({
        roleKey: row.roleKey,
        permissionKey,
        description:
          PERMISSIONS[permissionKey as keyof typeof PERMISSIONS]?.description ?? permissionKey,
        impact: impactForRemoval(row.roleKey, permissionKey),
      });
    }
  }

  return {
    policy:
      "Additive sync remains the default. Excess grants on system roles should only be removed after explicit owner approval, with audit rows per role. Wave C does not change production grants.",
    steps: [
      "1. Run inspectSystemRolePermissionDrift() and retain the report.",
      "2. Review each proposedRemovals[].impact entry with the project owner.",
      "3. Confirm each excessKeys entry is unintended (not a deliberate custom grant).",
      "4. Apply removals only for isSystem roles, inside a transaction, writing audit action role.permissions.reconciled — only after owner authorisation.",
      "5. Re-run inspect and syncAccessCatalog to confirm missingKeys are empty and excessKeys cleared.",
    ],
    drift,
    proposedRemovals,
  };
}
