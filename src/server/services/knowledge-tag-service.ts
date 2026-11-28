import "server-only";

import { ZodError } from "zod";
import { assertPermission } from "@/server/access/guards";
import { hasPermission } from "@/server/access/catalog";
import type { Actor } from "@/server/access/types";
import { writeAudit } from "@/server/audit";
import { prisma } from "@/server/db";
import { AppError, ForbiddenError, isUniqueViolation } from "@/server/errors";
import { createKnowledgeTagSchema, type CreateKnowledgeTagInput } from "@/server/validators/knowledge";
import { zodFieldErrors } from "@/server/validators/common";

function slugify(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function parseCreate(input: unknown): CreateKnowledgeTagInput {
  try {
    return createKnowledgeTagSchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError("Check the tag details."), {
        fieldErrors: zodFieldErrors(error),
      });
    }
    throw error;
  }
}

export async function listKnowledgeTags(actor: Actor) {
  if (
    !hasPermission(actor.permissions, "knowledge.read_published") &&
    !hasPermission(actor.permissions, "knowledge.read") &&
    !hasPermission(actor.permissions, "knowledge.categories.manage")
  ) {
    throw new ForbiddenError();
  }
  return prisma.knowledgeTag.findMany({ orderBy: { name: "asc" } });
}

export async function createKnowledgeTag(actor: Actor, input: unknown) {
  assertPermission(actor, "knowledge.categories.manage");
  const data = parseCreate(input);
  const slug = slugify(data.name);
  if (!slug) throw new AppError("Enter a valid tag name.");
  try {
    const created = await prisma.knowledgeTag.create({
      data: { name: data.name.trim(), slug },
    });
    await writeAudit(prisma, {
      actorId: actor.id,
      action: "knowledge_tag.created",
      entityType: "knowledge_tag",
      entityId: created.id,
      summary: `Created knowledge tag ${created.name}.`,
      metadata: { slug: created.slug },
    });
    return created;
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("That tag already exists.");
    throw error;
  }
}

/** Resolve tag names to ids. Creates missing tags when the actor manages knowledge content. */
export async function resolveOrCreateTags(actor: Actor, tagNames: string[]) {
  const canCreate =
    hasPermission(actor.permissions, "knowledge.categories.manage") ||
    hasPermission(actor.permissions, "knowledge.create") ||
    hasPermission(actor.permissions, "knowledge.update");
  const unique = [...new Set(tagNames.map((name) => name.trim()).filter(Boolean))];
  const tags = [];
  for (const name of unique) {
    const slug = slugify(name);
    if (!slug) continue;
    const existing = await prisma.knowledgeTag.findUnique({ where: { slug } });
    if (existing) {
      tags.push(existing);
      continue;
    }
    if (!canCreate) throw new ForbiddenError("You cannot create new tags.");
    const created = await prisma.knowledgeTag.create({ data: { name, slug } });
    tags.push(created);
  }
  return tags;
}
