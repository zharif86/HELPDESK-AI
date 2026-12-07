import "server-only";

import { hasPermission } from "@/server/access/catalog";
import type { Actor } from "@/server/access/types";
import { prisma } from "@/server/db";

/**
 * Organisation-wide department listing is permission-driven.
 * TECHNICIAN role keys no longer expand department scope by themselves.
 */
export function hasOrganisationWideDepartmentAccess(actor: Actor) {
  return (
    hasPermission(actor.permissions, "departments.manage") ||
    hasPermission(actor.permissions, "tickets.read")
  );
}

async function departmentTreeIds(rootDepartmentId: string) {
  const rows = await prisma.department.findMany({
    where: { deletedAt: null },
    select: { id: true, parentId: true },
  });
  const children = new Map<string, string[]>();
  for (const row of rows) {
    if (!row.parentId) continue;
    const list = children.get(row.parentId) ?? [];
    list.push(row.id);
    children.set(row.parentId, list);
  }

  const allowed: string[] = [];
  const pending = [rootDepartmentId];
  const seen = new Set<string>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || seen.has(current)) continue;
    seen.add(current);
    allowed.push(current);
    for (const child of children.get(current) ?? []) pending.push(child);
  }
  return allowed;
}

/**
 * Null means every department. An array limits the actor to a department tree.
 *
 * Rules (Wave C RBAC-02):
 * - departments.manage or tickets.read → organisation-wide
 * - tickets.read_department (or DEPARTMENT_HEAD) without tickets.read → actor department tree
 * - departments.read alone (e.g. technician) → organisation-wide directory listing for pickers
 * - otherwise → empty
 */
export async function visibleDepartmentIds(actor: Actor): Promise<string[] | null> {
  if (hasOrganisationWideDepartmentAccess(actor)) return null;

  const scopedByDepartmentTickets =
    hasPermission(actor.permissions, "tickets.read_department") ||
    actor.roleKeys.includes("DEPARTMENT_HEAD");

  if (scopedByDepartmentTickets) {
    if (!actor.departmentId) return [];
    return departmentTreeIds(actor.departmentId);
  }

  if (hasPermission(actor.permissions, "departments.read")) return null;
  return [];
}

/** @deprecated Prefer hasOrganisationWideDepartmentAccess — kept for older imports. */
export function hasOrganisationScope(actor: Actor) {
  return hasOrganisationWideDepartmentAccess(actor);
}
