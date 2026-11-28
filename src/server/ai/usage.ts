import "server-only";

import { randomUUID } from "node:crypto";
import { prisma } from "@/server/db";
import { redact } from "@/server/redact";

export type AiUsageFeature = "chat" | "embed" | "retrieve" | "reindex" | "configure";

export async function recordAiUsage(input: {
  requestId?: string;
  actorId?: string | null;
  feature: AiUsageFeature;
  provider: string;
  model: string;
  outcome: "success" | "error" | "unavailable" | "rate_limited" | "disabled";
  errorCode?: string;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  sourceRefs?: string[];
  metadata?: Record<string, unknown>;
}) {
  return prisma.aiUsageLog.create({
    data: {
      requestId: input.requestId ?? randomUUID(),
      actorId: input.actorId ?? null,
      feature: input.feature,
      provider: input.provider,
      model: input.model,
      outcome: input.outcome,
      errorCode: input.errorCode ?? null,
      latencyMs: input.latencyMs ?? null,
      inputTokens: input.inputTokens ?? null,
      outputTokens: input.outputTokens ?? null,
      sourceRefs: input.sourceRefs ?? undefined,
      metadata: input.metadata ? (redact(input.metadata) as object) : undefined,
    },
  });
}

export function newAiRequestId() {
  return randomUUID();
}
