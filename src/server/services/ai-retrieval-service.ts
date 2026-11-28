import "server-only";

import { assertPermission } from "@/server/access/guards";
import type { Actor } from "@/server/access/types";
import { AiError } from "@/server/ai/errors";
import { minimisePersonalInformation } from "@/server/ai/prepare-content";
import { createEmbeddingProvider } from "@/server/ai/providers/factory";
import { assertAiRateLimit } from "@/server/ai/rate-limit";
import { cosineSimilarity } from "@/server/ai/similarity";
import type { RetrievedContextItem } from "@/server/ai/types";
import { newAiRequestId, recordAiUsage } from "@/server/ai/usage";
import { prisma } from "@/server/db";
import { ensureAiConfigurationRow, getProviderSelection } from "@/server/services/ai-configuration-service";

function asNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => Number(item)).filter((item) => Number.isFinite(item));
}

/**
 * Retrieve published KB chunks for RAG. Requires ai.use.
 * Draft / in-review / approved / archived content is excluded (inactive or unpublished).
 */
export async function retrieveKnowledgeForRag(
  actor: Actor,
  query: string,
  options?: { limit?: number },
): Promise<{ items: RetrievedContextItem[]; requestId: string }> {
  assertPermission(actor, "ai.use");
  const requestId = newAiRequestId();
  const started = Date.now();
  const config = await ensureAiConfigurationRow();
  const selection = await getProviderSelection();

  if (!selection.enabled) {
    await recordAiUsage({
      requestId,
      actorId: actor.id,
      feature: "retrieve",
      provider: selection.embeddingProviderKey,
      model: selection.embeddingModel || "n/a",
      outcome: "disabled",
      errorCode: "disabled",
      latencyMs: Date.now() - started,
    });
    throw new AiError("AI is disabled.", "disabled", {
      provider: selection.embeddingProviderKey,
    });
  }

  await assertAiRateLimit({
    actorId: actor.id,
    limitPerHour: config.maxRequestsPerUserPerHour,
    feature: "retrieve",
    provider: selection.embeddingProviderKey,
    model: selection.embeddingModel || "n/a",
  });

  const embedding = createEmbeddingProvider(selection);
  if (!(await embedding.isAvailable())) {
    await recordAiUsage({
      requestId,
      actorId: actor.id,
      feature: "retrieve",
      provider: selection.embeddingProviderKey,
      model: selection.embeddingModel || "n/a",
      outcome: "unavailable",
      errorCode: "unavailable",
      latencyMs: Date.now() - started,
    });
    throw new AiError("Embedding provider is unavailable.", "unavailable", {
      provider: selection.embeddingProviderKey,
      model: selection.embeddingModel,
    });
  }

  const cleanedQuery = minimisePersonalInformation(query.trim());
  if (!cleanedQuery) {
    throw new AiError("Enter a question to search the Knowledge Base.", "invalid_request");
  }

  const queryEmbedding = await embedding.embed({
    texts: [cleanedQuery],
    timeoutMs: config.requestTimeoutMs,
  });
  const queryVector = queryEmbedding.vectors[0]!;

  if (
    queryEmbedding.provider !== selection.embeddingProviderKey ||
    queryEmbedding.dimensions !== selection.embeddingDimensions ||
    queryEmbedding.embeddingVersion !== selection.embeddingVersion
  ) {
    await recordAiUsage({
      requestId,
      actorId: actor.id,
      feature: "retrieve",
      provider: queryEmbedding.provider,
      model: queryEmbedding.model,
      outcome: "error",
      errorCode: "incompatible_embedding",
      latencyMs: Date.now() - started,
    });
    throw new AiError(
      "Embedding configuration is incompatible with the active settings. Re-index after fixing configuration.",
      "incompatible_embedding",
      { provider: queryEmbedding.provider, model: queryEmbedding.model },
    );
  }

  const publishedIds = (
    await prisma.knowledgeArticle.findMany({
      where: { deletedAt: null, status: "PUBLISHED" },
      select: { id: true },
    })
  ).map((row) => row.id);

  const rows = await prisma.documentEmbedding.findMany({
    where: {
      provider: queryEmbedding.provider,
      model: queryEmbedding.model,
      dimensions: queryEmbedding.dimensions,
      embeddingVersion: queryEmbedding.embeddingVersion,
      chunk: {
        isActive: true,
        articleId: { in: publishedIds.length ? publishedIds : ["__none__"] },
      },
    },
    include: { chunk: true },
  });

  const scored = rows
    .map((row) => ({
      row,
      score: cosineSimilarity(queryVector, asNumberArray(row.vector)),
    }))
    .filter((item) => item.score >= config.minRetrievalScore)
    .sort((a, b) => b.score - a.score);

  const limit = options?.limit && options.limit > 0 ? Math.min(options.limit, 10) : 5;
  const items: RetrievedContextItem[] = scored.slice(0, limit).map(({ row, score }) => ({
    articleId: row.chunk.articleId,
    number: row.chunk.articleNumber,
    title: row.chunk.articleTitle,
    excerpt: minimisePersonalInformation(row.chunk.content).slice(0, 600),
    score,
    locale: row.chunk.locale,
  }));

  await recordAiUsage({
    requestId,
    actorId: actor.id,
    feature: "retrieve",
    provider: queryEmbedding.provider,
    model: queryEmbedding.model,
    outcome: "success",
    latencyMs: Date.now() - started,
    sourceRefs: [...new Set(items.map((item) => item.number))],
    metadata: { hitCount: items.length, scanned: rows.length },
  });

  return { items, requestId };
}
