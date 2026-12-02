import "server-only";

import { writeAudit } from "@/server/audit";
import { prisma } from "@/server/db";
import { logger } from "@/server/logger";
import {
  reindexPublishedArticle,
  removeArticleFromIndex,
} from "@/server/services/ai-indexing-service";
import type { KnowledgeRetrievalIndexStatus } from "@/generated/prisma/client";

function shortError(error: unknown) {
  const message = error instanceof Error ? error.message : "indexing_failed";
  return message.replace(/\s+/g, " ").trim().slice(0, 240);
}

async function setIndexState(
  articleId: string,
  status: KnowledgeRetrievalIndexStatus,
  errorMessage: string | null,
) {
  await prisma.knowledgeArticle.update({
    where: { id: articleId },
    data: {
      retrievalIndexStatus: status,
      retrievalIndexedAt: status === "INDEXED" || status === "REMOVED" ? new Date() : null,
      retrievalIndexError: errorMessage,
    },
  });
}

/**
 * After publish: article lifecycle already committed.
 * Indexing is best-effort and separately observable (Wave B2).
 */
export async function indexPublishedArticleSafely(input: {
  articleId: string;
  articleNumber: string;
  actorId: string;
}) {
  await setIndexState(input.articleId, "PENDING", null);
  try {
    const result = await reindexPublishedArticle(input.articleId, input.actorId);
    // Chunks may exist without embeddings when provider unavailable — still "INDEXED" for text retrieval readiness;
    // embedded flag is recorded in audit metadata.
    await setIndexState(input.articleId, "INDEXED", null);
    await writeAudit(prisma, {
      actorId: input.actorId,
      action: "knowledge_article.index_succeeded",
      entityType: "knowledge_article",
      entityId: input.articleId,
      summary: `Retrieval index updated for ${input.articleNumber}.`,
      metadata: {
        number: input.articleNumber,
        chunkCount: result.chunkCount,
        embedded: result.embedded,
      },
    });
    return { ok: true as const, ...result };
  } catch (error) {
    const message = shortError(error);
    await setIndexState(input.articleId, "FAILED", message);
    logger.error("knowledge_article.index_failed", {
      articleId: input.articleId,
      number: input.articleNumber,
      error: message,
    });
    await writeAudit(prisma, {
      actorId: input.actorId,
      action: "knowledge_article.index_failed",
      entityType: "knowledge_article",
      entityId: input.articleId,
      summary: `Retrieval indexing failed for ${input.articleNumber}.`,
      metadata: { number: input.articleNumber, error: message },
    });
    return { ok: false as const, error: message };
  }
}

/** Archive/restore: remove retrieval data; article status already changed. */
export async function removeArticleIndexSafely(input: {
  articleId: string;
  articleNumber: string;
  actorId: string;
  reason: "archived" | "restored";
}) {
  try {
    await removeArticleFromIndex(input.articleId, input.actorId);
    await setIndexState(input.articleId, "REMOVED", null);
    await writeAudit(prisma, {
      actorId: input.actorId,
      action: "knowledge_article.index_removed",
      entityType: "knowledge_article",
      entityId: input.articleId,
      summary: `Retrieval index removed for ${input.articleNumber} (${input.reason}).`,
      metadata: { number: input.articleNumber, reason: input.reason },
    });
    return { ok: true as const };
  } catch (error) {
    const message = shortError(error);
    await setIndexState(input.articleId, "FAILED", message);
    logger.error("knowledge_article.index_remove_failed", {
      articleId: input.articleId,
      number: input.articleNumber,
      error: message,
    });
    await writeAudit(prisma, {
      actorId: input.actorId,
      action: "knowledge_article.index_failed",
      entityType: "knowledge_article",
      entityId: input.articleId,
      summary: `Retrieval index removal failed for ${input.articleNumber}.`,
      metadata: { number: input.articleNumber, reason: input.reason, error: message },
    });
    return { ok: false as const, error: message };
  }
}

/**
 * Idempotent retry for published articles with FAILED/PENDING/NONE index status.
 * Refuses non-published articles (will deactivate any stray chunks via reindex path).
 */
export async function retryKnowledgeArticleIndexing(actorId: string, articleId: string) {
  const article = await prisma.knowledgeArticle.findFirst({
    where: { id: articleId, deletedAt: null },
    select: { id: true, number: true, status: true, retrievalIndexStatus: true },
  });
  if (!article) throw new Error("Article not found.");
  if (article.status !== "PUBLISHED") {
    await removeArticleIndexSafely({
      articleId: article.id,
      articleNumber: article.number,
      actorId,
      reason: "restored",
    });
    return { ok: true as const, skipped: true as const, reason: "not_published" };
  }
  return indexPublishedArticleSafely({
    articleId: article.id,
    articleNumber: article.number,
    actorId,
  });
}
