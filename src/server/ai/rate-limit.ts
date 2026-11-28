import "server-only";

import { AiError } from "@/server/ai/errors";
import { prisma } from "@/server/db";
import { recordAiUsage } from "@/server/ai/usage";

/**
 * Application-level per-user rate limit based on ai_usage_logs.
 * Does not depend on Redis or reverse-proxy modules.
 */
export async function assertAiRateLimit(input: {
  actorId: string;
  limitPerHour: number;
  feature: string;
  provider: string;
  model: string;
}) {
  if (input.limitPerHour <= 0) {
    throw new AiError("AI rate limit is misconfigured.", "invalid_request");
  }
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const count = await prisma.aiUsageLog.count({
    where: {
      actorId: input.actorId,
      createdAt: { gte: since },
      feature: { in: ["chat", "embed", "retrieve", "reindex"] },
    },
  });
  if (count >= input.limitPerHour) {
    await recordAiUsage({
      actorId: input.actorId,
      feature: "chat",
      provider: input.provider,
      model: input.model,
      outcome: "rate_limited",
      errorCode: "rate_limited",
      metadata: { feature: input.feature, count, limitPerHour: input.limitPerHour },
    });
    throw new AiError(
      "You have reached the AI request limit for this hour. Try again later.",
      "rate_limited",
      { provider: input.provider, model: input.model },
    );
  }
  return { count, limitPerHour: input.limitPerHour, remaining: input.limitPerHour - count };
}
