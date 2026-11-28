import "server-only";

import { prepareArticleChunks } from "@/server/ai/prepare-content";
import { createEmbeddingProvider } from "@/server/ai/providers/factory";
import { newAiRequestId, recordAiUsage } from "@/server/ai/usage";
import type { RetrievalIndexCaller } from "@/server/knowledge/retrieval-access";
import { prisma } from "@/server/db";
import { listArticlesForRetrievalIndex } from "@/server/services/knowledge-article-service";
import { getProviderSelection } from "@/server/services/ai-configuration-service";

/**
 * Reindex one published article: replace chunks, embed with active provider when available.
 * Attachments are never indexed (RAG v1).
 */
export async function reindexPublishedArticle(articleId: string, actorId?: string | null) {
  const started = Date.now();
  const requestId = newAiRequestId();
  const article = await prisma.knowledgeArticle.findFirst({
    where: { id: articleId, deletedAt: null, status: "PUBLISHED" },
    select: {
      id: true,
      number: true,
      title: true,
      locale: true,
      problemDescription: true,
      symptoms: true,
      possibleCauses: true,
      prerequisites: true,
      solutionSteps: true,
      warnings: true,
      escalationConditions: true,
      keywords: true,
    },
  });

  if (!article) {
    await deactivateArticleChunks(articleId);
    await recordAiUsage({
      requestId,
      actorId,
      feature: "reindex",
      provider: "n/a",
      model: "n/a",
      outcome: "success",
      latencyMs: Date.now() - started,
      metadata: { articleId, action: "deactivate_non_published" },
    });
    return { articleId, chunkCount: 0, embedded: false };
  }

  const prepared = prepareArticleChunks({
    ...article,
    locale: article.locale,
  });

  await prisma.$transaction(async (tx) => {
    await tx.documentEmbedding.deleteMany({
      where: { chunk: { articleId } },
    });
    await tx.documentChunk.deleteMany({ where: { articleId } });
    for (const chunk of prepared) {
      await tx.documentChunk.create({
        data: {
          articleId: article.id,
          articleNumber: article.number,
          articleTitle: article.title,
          locale: article.locale,
          chunkIndex: chunk.chunkIndex,
          section: chunk.section,
          content: chunk.content,
          contentHash: chunk.contentHash,
          isActive: true,
        },
      });
    }
  });

  const selection = await getProviderSelection();
  const embedding = createEmbeddingProvider(selection);
  if (!(await embedding.isAvailable())) {
    await recordAiUsage({
      requestId,
      actorId,
      feature: "reindex",
      provider: selection.embeddingProviderKey,
      model: selection.embeddingModel || "n/a",
      outcome: "unavailable",
      errorCode: "embedding_unavailable",
      latencyMs: Date.now() - started,
      sourceRefs: [article.number],
      metadata: { articleId, chunkCount: prepared.length },
    });
    return { articleId, chunkCount: prepared.length, embedded: false };
  }

  const chunks = await prisma.documentChunk.findMany({
    where: { articleId, isActive: true },
    orderBy: { chunkIndex: "asc" },
  });
  const result = await embedding.embed({
    texts: chunks.map((chunk) => chunk.content),
    timeoutMs: 30_000,
  });

  if (result.dimensions !== selection.embeddingDimensions) {
    await recordAiUsage({
      requestId,
      actorId,
      feature: "reindex",
      provider: result.provider,
      model: result.model,
      outcome: "error",
      errorCode: "incompatible_embedding",
      latencyMs: Date.now() - started,
      sourceRefs: [article.number],
    });
    throw new Error(
      `Embedding dimensions mismatch: provider returned ${result.dimensions}, config expects ${selection.embeddingDimensions}.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index]!;
      await tx.documentEmbedding.create({
        data: {
          chunkId: chunk.id,
          provider: result.provider,
          model: result.model,
          dimensions: result.dimensions,
          embeddingVersion: result.embeddingVersion,
          vector: result.vectors[index]!,
        },
      });
    }
  });

  await recordAiUsage({
    requestId,
    actorId,
    feature: "reindex",
    provider: result.provider,
    model: result.model,
    outcome: "success",
    latencyMs: Date.now() - started,
    sourceRefs: [article.number],
    metadata: { articleId, chunkCount: chunks.length, embedded: true },
  });

  return { articleId, chunkCount: chunks.length, embedded: true };
}

export async function deactivateArticleChunks(articleId: string) {
  await prisma.documentChunk.updateMany({
    where: { articleId },
    data: { isActive: false },
  });
  await prisma.documentEmbedding.deleteMany({
    where: { chunk: { articleId } },
  });
}

export async function removeArticleFromIndex(articleId: string, actorId?: string | null) {
  const started = Date.now();
  const requestId = newAiRequestId();
  await deactivateArticleChunks(articleId);
  await prisma.documentChunk.deleteMany({ where: { articleId } });
  await recordAiUsage({
    requestId,
    actorId,
    feature: "reindex",
    provider: "n/a",
    model: "n/a",
    outcome: "success",
    latencyMs: Date.now() - started,
    metadata: { articleId, action: "remove" },
  });
}

/** Full corpus rebuild for authorised indexer callers only. */
export async function reindexAllPublishedArticles(caller: RetrievalIndexCaller) {
  const articles = await listArticlesForRetrievalIndex(caller);
  const actorId = caller.kind === "user" ? caller.actor.id : null;
  const results = [];
  for (const article of articles) {
    results.push(await reindexPublishedArticle(article.id, actorId));
  }
  return { count: results.length, results };
}
