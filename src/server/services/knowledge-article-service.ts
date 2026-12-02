import "server-only";

import { ZodError } from "zod";
import { assertPermission } from "@/server/access/guards";
import { hasPermission } from "@/server/access/catalog";
import type { Actor } from "@/server/access/types";
import { writeAudit } from "@/server/audit";
import { prisma } from "@/server/db";
import { AppError, ForbiddenError } from "@/server/errors";
import { nextKnowledgeArticleNumber } from "@/server/knowledge/numbering";
import {
  assertRetrievalIndexAccess,
  type RetrievalIndexCaller,
} from "@/server/knowledge/retrieval-access";
import { canTransitionKnowledge } from "@/server/knowledge/workflow";
import { resolveOrCreateTags } from "@/server/services/knowledge-tag-service";
import {
  createKnowledgeArticleSchema,
  knowledgeFeedbackSchema,
  knowledgeReviewNoteSchema,
  searchPublishedKnowledgeSchema,
  updateKnowledgeArticleSchema,
  type CreateKnowledgeArticleInput,
  type UpdateKnowledgeArticleInput,
} from "@/server/validators/knowledge";
import { zodFieldErrors } from "@/server/validators/common";
import type { KnowledgeArticle, KnowledgeArticleStatus, Prisma } from "@/generated/prisma/client";

const PAGE_SIZE = 20;

const articleInclude = {
  category: { select: { id: true, code: true, name: true } },
  author: { select: { id: true, name: true, email: true } },
  reviewer: { select: { id: true, name: true, email: true } },
  tags: { include: { tag: true } },
  attachments: {
    orderBy: { createdAt: "desc" as const },
    include: { uploadedBy: { select: { id: true, name: true } } },
  },
  reviews: {
    orderBy: { createdAt: "desc" as const },
    take: 20,
    include: { actor: { select: { id: true, name: true } } },
  },
} as const;

function parseCreate(input: unknown): CreateKnowledgeArticleInput {
  try {
    return createKnowledgeArticleSchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError("Check the article details."), {
        fieldErrors: zodFieldErrors(error),
      });
    }
    throw error;
  }
}

function parseUpdate(input: unknown): UpdateKnowledgeArticleInput {
  try {
    return updateKnowledgeArticleSchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError("Check the article details."), {
        fieldErrors: zodFieldErrors(error),
      });
    }
    throw error;
  }
}

function parseNote(input: unknown) {
  try {
    return knowledgeReviewNoteSchema.parse(input ?? {});
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError("Check the review note."), {
        fieldErrors: zodFieldErrors(error),
      });
    }
    throw error;
  }
}

async function assertActiveCategory(categoryId: string) {
  const category = await prisma.knowledgeCategory.findFirst({
    where: { id: categoryId, isActive: true },
  });
  if (!category) throw new AppError("Choose an active knowledge category.");
  return category;
}

async function loadArticle(id: string) {
  const article = await prisma.knowledgeArticle.findFirst({
    where: { id, deletedAt: null },
    include: articleInclude,
  });
  if (!article) throw new AppError("Article not found.");
  return article;
}

function assertCanReadArticle(actor: Actor, status: KnowledgeArticleStatus) {
  if (status === "PUBLISHED" && hasPermission(actor.permissions, "knowledge.read_published")) {
    return;
  }
  if (hasPermission(actor.permissions, "knowledge.read")) return;
  throw new ForbiddenError("You do not have permission to view this article.");
}

function snapshotData(article: KnowledgeArticle, changeSummary: string | null) {
  return {
    articleId: article.id,
    version: article.version,
    title: article.title,
    problemDescription: article.problemDescription,
    symptoms: article.symptoms,
    possibleCauses: article.possibleCauses,
    prerequisites: article.prerequisites,
    solutionSteps: article.solutionSteps,
    warnings: article.warnings,
    escalationConditions: article.escalationConditions,
    keywords: article.keywords,
    locale: article.locale,
    status: article.status,
    categoryId: article.categoryId,
    changeSummary,
    createdById: article.updatedById ?? article.createdById,
  };
}

async function recordReview(
  tx: Prisma.TransactionClient,
  input: {
    articleId: string;
    actorId: string;
    action: string;
    fromStatus: KnowledgeArticleStatus;
    toStatus: KnowledgeArticleStatus;
    note?: string | null;
  },
) {
  await tx.knowledgeArticleReview.create({
    data: {
      articleId: input.articleId,
      actorId: input.actorId,
      action: input.action,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      note: input.note ?? null,
    },
  });
}

export async function createKnowledgeArticle(actor: Actor, input: unknown) {
  assertPermission(actor, "knowledge.create");
  const data = parseCreate(input);
  await assertActiveCategory(data.categoryId);
  const tags = await resolveOrCreateTags(actor, data.tagNames);

  const created = await prisma.$transaction(async (tx) => {
    const number = await nextKnowledgeArticleNumber(tx);
    const article = await tx.knowledgeArticle.create({
      data: {
        number,
        title: data.title,
        problemDescription: data.problemDescription,
        symptoms: data.symptoms,
        possibleCauses: data.possibleCauses,
        prerequisites: data.prerequisites,
        solutionSteps: data.solutionSteps,
        warnings: data.warnings,
        escalationConditions: data.escalationConditions,
        keywords: data.keywords,
        locale: data.locale,
        status: "DRAFT",
        version: 1,
        categoryId: data.categoryId,
        authorId: actor.id,
        createdById: actor.id,
        updatedById: actor.id,
        tags: { create: tags.map((tag) => ({ tagId: tag.id })) },
      },
    });
    await tx.knowledgeArticleVersion.create({
      data: snapshotData(article, "Initial draft"),
    });
    return article;
  });

  await writeAudit(prisma, {
    actorId: actor.id,
    action: "knowledge_article.created",
    entityType: "knowledge_article",
    entityId: created.id,
    summary: `Created knowledge article ${created.number}.`,
    metadata: { number: created.number, status: created.status },
  });
  return loadArticle(created.id);
}

export async function updateKnowledgeArticle(actor: Actor, id: string, input: unknown) {
  assertPermission(actor, "knowledge.update");
  const data = parseUpdate(input);
  const existing = await loadArticle(id);
  if (existing.status === "PUBLISHED" || existing.status === "ARCHIVED") {
    throw new AppError("Archive or move the article back to draft before editing published content.");
  }
  if (existing.status === "IN_REVIEW") {
    throw new AppError("Withdraw the article from review before editing.");
  }
  await assertActiveCategory(data.categoryId);
  const tags = await resolveOrCreateTags(actor, data.tagNames);
  const nextVersion = existing.version + 1;

  const updated = await prisma.$transaction(async (tx) => {
    await tx.knowledgeArticleTag.deleteMany({ where: { articleId: id } });
    const article = await tx.knowledgeArticle.update({
      where: { id },
      data: {
        title: data.title,
        problemDescription: data.problemDescription,
        symptoms: data.symptoms,
        possibleCauses: data.possibleCauses,
        prerequisites: data.prerequisites,
        solutionSteps: data.solutionSteps,
        warnings: data.warnings,
        escalationConditions: data.escalationConditions,
        keywords: data.keywords,
        locale: data.locale,
        categoryId: data.categoryId,
        version: nextVersion,
        updatedById: actor.id,
        tags: { create: tags.map((tag) => ({ tagId: tag.id })) },
      },
    });
    await tx.knowledgeArticleVersion.create({
      data: snapshotData(article, data.changeSummary ?? "Content updated"),
    });
    return article;
  });

  await writeAudit(prisma, {
    actorId: actor.id,
    action: "knowledge_article.updated",
    entityType: "knowledge_article",
    entityId: updated.id,
    summary: `Updated knowledge article ${updated.number} to version ${updated.version}.`,
    metadata: { number: updated.number, version: updated.version },
  });
  return loadArticle(updated.id);
}

export async function getKnowledgeArticle(actor: Actor, id: string) {
  const article = await loadArticle(id);
  assertCanReadArticle(actor, article.status);
  // Published-only readers must not receive staff email addresses (KB-R05).
  if (!hasPermission(actor.permissions, "knowledge.read")) {
    return {
      ...article,
      author: { id: article.author.id, name: article.author.name, email: null as string | null },
      reviewer: article.reviewer
        ? { id: article.reviewer.id, name: article.reviewer.name, email: null as string | null }
        : null,
    };
  }
  return article;
}

export async function listKnowledgeArticles(
  actor: Actor,
  query?: { status?: KnowledgeArticleStatus; q?: string; page?: number; categoryId?: string },
) {
  const page = query?.page && query.page > 0 ? query.page : 1;
  const q = query?.q?.trim();

  if (hasPermission(actor.permissions, "knowledge.read")) {
    const where: Prisma.KnowledgeArticleWhereInput = {
      deletedAt: null,
      status: query?.status,
      categoryId: query?.categoryId || undefined,
      OR: q
        ? [
            { title: { contains: q, mode: "insensitive" } },
            { number: { contains: q, mode: "insensitive" } },
            { keywords: { contains: q, mode: "insensitive" } },
          ]
        : undefined,
    };
    const [total, items] = await Promise.all([
      prisma.knowledgeArticle.count({ where }),
      prisma.knowledgeArticle.findMany({
        where,
        include: articleInclude,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);
    return { items, total, page, pageSize: PAGE_SIZE };
  }

  if (!hasPermission(actor.permissions, "knowledge.read_published")) {
    throw new ForbiddenError();
  }
  return searchPublishedKnowledge(actor, { q: q ?? "", page });
}

/**
 * Published-only retrieval boundary for UI search and future RAG indexing.
 * Excludes drafts, in-review, approved-unpublished, archived, and soft-deleted articles.
 */
export async function searchPublishedKnowledge(actor: Actor, input: unknown = {}) {
  assertPermission(actor, "knowledge.read_published");
  let data;
  try {
    data = searchPublishedKnowledgeSchema.parse(input ?? {});
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError("Check the search filters."), {
        fieldErrors: zodFieldErrors(error),
      });
    }
    throw error;
  }

  const page = data.page && data.page > 0 ? data.page : 1;
  const q = data.q?.trim();
  const where: Prisma.KnowledgeArticleWhereInput = {
    deletedAt: null,
    status: "PUBLISHED",
    categoryId: data.categoryId ?? undefined,
    locale: data.locale,
    tags: data.tagSlug ? { some: { tag: { slug: data.tagSlug } } } : undefined,
    OR: q
      ? [
          { title: { contains: q, mode: "insensitive" } },
          { number: { contains: q, mode: "insensitive" } },
          { problemDescription: { contains: q, mode: "insensitive" } },
          { symptoms: { contains: q, mode: "insensitive" } },
          { solutionSteps: { contains: q, mode: "insensitive" } },
          { keywords: { contains: q, mode: "insensitive" } },
          { tags: { some: { tag: { name: { contains: q, mode: "insensitive" } } } } },
        ]
      : undefined,
  };

  const [total, items] = await Promise.all([
    prisma.knowledgeArticle.count({ where }),
    prisma.knowledgeArticle.findMany({
      where,
      include: articleInclude,
      orderBy: [{ publishedAt: "desc" }, { title: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  return {
    items: items.map((item) => ({
      id: item.id,
      number: item.number,
      title: item.title,
      locale: item.locale,
      category: item.category,
      tags: item.tags.map((row) => row.tag),
      publishedAt: item.publishedAt,
      version: item.version,
      // Source reference fields for future RAG attribution.
      sourceRef: { articleId: item.id, number: item.number, title: item.title },
    })),
    total,
    page,
    pageSize: PAGE_SIZE,
  };
}

/**
 * Clean boundary for Phase 3C indexing — published, non-deleted only.
 * Requires {@link RetrievalIndexCaller}: manager/admin user or configured system job.
 * Do not expose this as a browser Server Action.
 */
export async function listArticlesForRetrievalIndex(caller: RetrievalIndexCaller) {
  assertRetrievalIndexAccess(caller);
  return prisma.knowledgeArticle.findMany({
    where: { deletedAt: null, status: "PUBLISHED" },
    select: {
      id: true,
      number: true,
      title: true,
      problemDescription: true,
      symptoms: true,
      possibleCauses: true,
      prerequisites: true,
      solutionSteps: true,
      warnings: true,
      escalationConditions: true,
      keywords: true,
      locale: true,
      categoryId: true,
      version: true,
      updatedAt: true,
      tags: { select: { tag: { select: { slug: true, name: true } } } },
      // Attachment metadata for traceability; Phase 3C decides whether to embed file text.
      attachments: {
        select: { id: true, originalName: true, mimeType: true, sizeBytes: true },
      },
    },
  });
}

export async function listKnowledgeArticleVersions(actor: Actor, articleId: string) {
  assertPermission(actor, "knowledge.read");
  await loadArticle(articleId);
  return prisma.knowledgeArticleVersion.findMany({
    where: { articleId },
    orderBy: { version: "desc" },
  });
}

async function transitionArticle(
  actor: Actor,
  id: string,
  toStatus: KnowledgeArticleStatus,
  permission:
    | "knowledge.submit_review"
    | "knowledge.approve"
    | "knowledge.publish"
    | "knowledge.archive",
  action: string,
  noteInput?: unknown,
  extras?: Prisma.KnowledgeArticleUncheckedUpdateInput,
) {
  assertPermission(actor, permission);
  const note = parseNote(noteInput).note;
  const existing = await loadArticle(id);
  if (!canTransitionKnowledge(existing.status, toStatus)) {
    throw new AppError(`Cannot move an article from ${existing.status} to ${toStatus}.`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const article = await tx.knowledgeArticle.update({
      where: { id },
      data: {
        ...extras,
        status: toStatus,
        version: existing.version + 1,
        updatedById: actor.id,
      },
    });
    await recordReview(tx, {
      articleId: id,
      actorId: actor.id,
      action,
      fromStatus: existing.status,
      toStatus,
      note,
    });
    await tx.knowledgeArticleVersion.create({
      data: snapshotData(article, note ?? `Status changed to ${toStatus}`),
    });
    return article;
  });

  await writeAudit(prisma, {
    actorId: actor.id,
    action: `knowledge_article.${action}`,
    entityType: "knowledge_article",
    entityId: updated.id,
    summary: `Article ${updated.number}: ${existing.status} -> ${toStatus}.`,
    metadata: {
      number: updated.number,
      fromStatus: existing.status,
      toStatus,
      // note omitted from audit when it might contain operational detail; store action only
    },
  });
  return loadArticle(updated.id);
}

export async function submitKnowledgeArticle(actor: Actor, id: string, noteInput?: unknown) {
  return transitionArticle(actor, id, "IN_REVIEW", "knowledge.submit_review", "submitted", noteInput);
}

export async function approveKnowledgeArticle(actor: Actor, id: string, noteInput?: unknown) {
  return transitionArticle(actor, id, "APPROVED", "knowledge.approve", "approved", noteInput, {
    reviewerId: actor.id,
  });
}

export async function rejectKnowledgeArticle(actor: Actor, id: string, noteInput?: unknown) {
  return transitionArticle(actor, id, "DRAFT", "knowledge.approve", "rejected", noteInput);
}

export async function publishKnowledgeArticle(actor: Actor, id: string, noteInput?: unknown) {
  const existing = await loadArticle(id);
  const attachmentTrace = existing.attachments.map((file) => ({
    id: file.id,
    originalName: file.originalName,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
  }));
  const published = await transitionArticle(
    actor,
    id,
    "PUBLISHED",
    "knowledge.publish",
    "published",
    noteInput,
    {
      publishedAt: new Date(),
      archivedAt: null,
    },
  );
  await writeAudit(prisma, {
    actorId: actor.id,
    action: "knowledge_article.published_attachment_set",
    entityType: "knowledge_article",
    entityId: published.id,
    summary: `Published attachment set recorded for ${published.number}.`,
    metadata: { number: published.number, attachments: attachmentTrace },
  });
  // Phase 3C/B2: index after publish commit. Publication success ≠ index success.
  const { indexPublishedArticleSafely } = await import("@/server/services/knowledge-index-lifecycle");
  await indexPublishedArticleSafely({
    articleId: published.id,
    articleNumber: published.number,
    actorId: actor.id,
  });
  return published;
}

export async function archiveKnowledgeArticle(actor: Actor, id: string, noteInput?: unknown) {
  const archived = await transitionArticle(actor, id, "ARCHIVED", "knowledge.archive", "archived", noteInput, {
    archivedAt: new Date(),
  });
  const { removeArticleIndexSafely } = await import("@/server/services/knowledge-index-lifecycle");
  await removeArticleIndexSafely({
    articleId: archived.id,
    articleNumber: archived.number,
    actorId: actor.id,
    reason: "archived",
  });
  return archived;
}

export async function restoreKnowledgeArticle(actor: Actor, id: string, noteInput?: unknown) {
  const restored = await transitionArticle(actor, id, "DRAFT", "knowledge.archive", "restored", noteInput, {
    archivedAt: null,
    publishedAt: null,
  });
  const { removeArticleIndexSafely } = await import("@/server/services/knowledge-index-lifecycle");
  await removeArticleIndexSafely({
    articleId: restored.id,
    articleNumber: restored.number,
    actorId: actor.id,
    reason: "restored",
  });
  return restored;
}

/** Idempotent retrieval-index retry for published articles (Wave B2). */
export async function retryKnowledgeArticleIndexing(actor: Actor, articleId: string) {
  assertPermission(actor, "knowledge.publish");
  const { retryKnowledgeArticleIndexing: retry } = await import(
    "@/server/services/knowledge-index-lifecycle"
  );
  return retry(actor.id, articleId);
}

export async function getKnowledgeDashboardStats(actor: Actor) {
  if (hasPermission(actor.permissions, "knowledge.read")) {
    const [draft, inReview, approved, published, archived] = await Promise.all([
      prisma.knowledgeArticle.count({ where: { deletedAt: null, status: "DRAFT" } }),
      prisma.knowledgeArticle.count({ where: { deletedAt: null, status: "IN_REVIEW" } }),
      prisma.knowledgeArticle.count({ where: { deletedAt: null, status: "APPROVED" } }),
      prisma.knowledgeArticle.count({ where: { deletedAt: null, status: "PUBLISHED" } }),
      prisma.knowledgeArticle.count({ where: { deletedAt: null, status: "ARCHIVED" } }),
    ]);
    return {
      mode: "manage" as const,
      draft,
      inReview,
      approved,
      published,
      archived,
      total: draft + inReview + approved + published + archived,
    };
  }
  assertPermission(actor, "knowledge.read_published");
  const published = await prisma.knowledgeArticle.count({
    where: { deletedAt: null, status: "PUBLISHED" },
  });
  return { mode: "reader" as const, published, total: published };
}

export async function submitKnowledgeArticleFeedback(actor: Actor, articleId: string, input: unknown) {
  assertPermission(actor, "knowledge.feedback");
  let data;
  try {
    data = knowledgeFeedbackSchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError("Check the feedback."), {
        fieldErrors: zodFieldErrors(error),
      });
    }
    throw error;
  }
  const article = await loadArticle(articleId);
  if (article.status !== "PUBLISHED") {
    throw new AppError("Feedback is only accepted on published articles.");
  }
  const saved = await prisma.knowledgeArticleFeedback.upsert({
    where: { articleId_userId: { articleId, userId: actor.id } },
    create: {
      articleId,
      userId: actor.id,
      helpful: data.helpful,
      comment: data.comment,
    },
    update: {
      helpful: data.helpful,
      comment: data.comment,
    },
  });
  await writeAudit(prisma, {
    actorId: actor.id,
    action: "knowledge_article.feedback",
    entityType: "knowledge_article",
    entityId: articleId,
    summary: `Feedback recorded for ${article.number}.`,
    metadata: { helpful: data.helpful, number: article.number },
  });
  return saved;
}
