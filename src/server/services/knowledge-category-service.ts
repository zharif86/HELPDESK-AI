import "server-only";

import { ZodError } from "zod";
import { assertPermission } from "@/server/access/guards";
import type { Actor } from "@/server/access/types";
import { writeAudit } from "@/server/audit";
import { prisma } from "@/server/db";
import { AppError, ForbiddenError, isUniqueViolation } from "@/server/errors";
import { parentCreatesCycle } from "@/server/org/cycles";
import {
  createKnowledgeCategorySchema,
  updateKnowledgeCategorySchema,
  type CreateKnowledgeCategoryInput,
  type UpdateKnowledgeCategoryInput,
} from "@/server/validators/knowledge";
import { zodFieldErrors } from "@/server/validators/common";

function parseCreate(input: unknown): CreateKnowledgeCategoryInput {
  try {
    return createKnowledgeCategorySchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError("Check the category details."), {
        fieldErrors: zodFieldErrors(error),
      });
    }
    throw error;
  }
}

function parseUpdate(input: unknown): UpdateKnowledgeCategoryInput {
  try {
    return updateKnowledgeCategorySchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError("Check the category details."), {
        fieldErrors: zodFieldErrors(error),
      });
    }
    throw error;
  }
}

function assertCanBrowse(actor: Actor) {
  if (
    !actor.permissions.includes("knowledge.read_published") &&
    !actor.permissions.includes("knowledge.read") &&
    !actor.permissions.includes("knowledge.categories.manage")
  ) {
    throw new ForbiddenError();
  }
}

export async function listKnowledgeCategories(actor: Actor, options?: { activeOnly?: boolean }) {
  assertCanBrowse(actor);
  return prisma.knowledgeCategory.findMany({
    where: options?.activeOnly ? { isActive: true } : undefined,
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      parent: { select: { id: true, name: true, code: true } },
      _count: { select: { articles: true, children: true } },
    },
  });
}

export async function createKnowledgeCategory(actor: Actor, input: unknown) {
  assertPermission(actor, "knowledge.categories.manage");
  const data = parseCreate(input);
  if (data.parentId) {
    const parent = await prisma.knowledgeCategory.findUnique({ where: { id: data.parentId } });
    if (!parent) throw new AppError("Choose a valid parent category.");
  }
  try {
    const created = await prisma.knowledgeCategory.create({
      data: {
        code: data.code,
        name: data.name,
        description: data.description,
        parentId: data.parentId,
        isActive: data.isActive,
        sortOrder: data.sortOrder,
        updatedById: actor.id,
      },
    });
    await writeAudit(prisma, {
      actorId: actor.id,
      action: "knowledge_category.created",
      entityType: "knowledge_category",
      entityId: created.id,
      summary: `Created knowledge category ${created.code}.`,
      metadata: { code: created.code },
    });
    return created;
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("That category code is already in use.");
    throw error;
  }
}

export async function updateKnowledgeCategory(actor: Actor, id: string, input: unknown) {
  assertPermission(actor, "knowledge.categories.manage");
  const data = parseUpdate(input);
  const existing = await prisma.knowledgeCategory.findUnique({ where: { id } });
  if (!existing) throw new AppError("Category not found.");
  if (data.parentId === id) throw new AppError("A category cannot be its own parent.");
  if (data.parentId) {
    const parent = await prisma.knowledgeCategory.findUnique({ where: { id: data.parentId } });
    if (!parent) throw new AppError("Choose a valid parent category.");
    const rows = await prisma.knowledgeCategory.findMany({ select: { id: true, parentId: true } });
    const parentById = new Map(rows.map((row) => [row.id, row.parentId]));
    if (parentCreatesCycle(id, data.parentId, parentById)) {
      throw new AppError("That parent would create a category loop.");
    }
  }
  const updated = await prisma.knowledgeCategory.update({
    where: { id },
    data: {
      name: data.name,
      description: data.description,
      parentId: data.parentId,
      isActive: data.isActive,
      sortOrder: data.sortOrder,
      updatedById: actor.id,
    },
  });
  await writeAudit(prisma, {
    actorId: actor.id,
    action: "knowledge_category.updated",
    entityType: "knowledge_category",
    entityId: updated.id,
    summary: `Updated knowledge category ${updated.code}.`,
  });
  return updated;
}
