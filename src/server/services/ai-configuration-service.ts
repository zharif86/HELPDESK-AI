import "server-only";

import { ZodError } from "zod";
import { assertPermission } from "@/server/access/guards";
import type { Actor } from "@/server/access/types";
import { writeAudit } from "@/server/audit";
import { areExternalAiCallsAllowed } from "@/server/ai/external-guard";
import { PROVIDER_CAPABILITIES, getProviderCapability } from "@/server/ai/providers/capabilities";
import { createChatProvider, createEmbeddingProvider, type ProviderSelection } from "@/server/ai/providers/factory";
import type { AiProviderKey } from "@/server/ai/types";
import { recordAiUsage } from "@/server/ai/usage";
import { prisma } from "@/server/db";
import { AppError } from "@/server/errors";
import {
  updateAiConfigurationSchema,
  type UpdateAiConfigurationInput,
} from "@/server/validators/ai";
import { zodFieldErrors } from "@/server/validators/common";

const DEFAULT_ID = "default";

export async function ensureAiConfigurationRow() {
  return prisma.aiConfiguration.upsert({
    where: { id: DEFAULT_ID },
    create: { id: DEFAULT_ID },
    update: {},
  });
}

export async function getAiConfiguration(actor: Actor) {
  assertPermission(actor, "ai.configure");
  return ensureAiConfigurationRow();
}

/** Non-secret status for callers with ai.use — never returns credentials. */
export async function getAiRuntimeStatus(actor: Actor) {
  assertPermission(actor, "ai.use");
  const config = await ensureAiConfigurationRow();
  return {
    enabled: config.enabled,
    chatProviderKey: config.chatProviderKey,
    chatProviderLabel: getProviderCapability(config.chatProviderKey as AiProviderKey)?.displayName ?? config.chatProviderKey,
    chatModel: config.chatModel,
    embeddingProviderKey: config.embeddingProviderKey,
    embeddingProviderLabel:
      getProviderCapability(config.embeddingProviderKey as AiProviderKey)?.displayName ??
      config.embeddingProviderKey,
    embeddingModel: config.embeddingModel,
    embeddingDimensions: config.embeddingDimensions,
    embeddingVersion: config.embeddingVersion,
    externalCallsAllowed: areExternalAiCallsAllowed(),
    capabilities: PROVIDER_CAPABILITIES.map((item) => ({
      key: item.key,
      kind: item.kind,
      displayName: item.displayName,
      requiresApiKey: item.requiresApiKey,
      supportsLocalBaseUrl: item.supportsLocalBaseUrl,
    })),
  };
}

export async function getProviderSelection(): Promise<ProviderSelection> {
  const config = await ensureAiConfigurationRow();
  return {
    enabled: config.enabled,
    chatProviderKey: config.chatProviderKey as AiProviderKey,
    chatModel: config.chatModel,
    embeddingProviderKey: config.embeddingProviderKey as AiProviderKey,
    embeddingModel: config.embeddingModel,
    embeddingDimensions: config.embeddingDimensions,
    embeddingVersion: config.embeddingVersion,
  };
}

export async function getRuntimeAiProviders() {
  const selection = await getProviderSelection();
  return {
    selection,
    chat: createChatProvider(selection),
    embedding: createEmbeddingProvider(selection),
    config: await ensureAiConfigurationRow(),
  };
}

export async function updateAiConfiguration(actor: Actor, input: unknown) {
  assertPermission(actor, "ai.configure");
  let data: UpdateAiConfigurationInput;
  try {
    data = updateAiConfigurationSchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError("Check the AI configuration."), {
        fieldErrors: zodFieldErrors(error),
      });
    }
    throw error;
  }

  const chatCap = getProviderCapability(data.chatProviderKey);
  const embedCap = getProviderCapability(data.embeddingProviderKey);
  if (!chatCap || !embedCap) {
    throw new AppError("Unknown provider selected.");
  }

  const updated = await prisma.aiConfiguration.upsert({
    where: { id: DEFAULT_ID },
    create: {
      id: DEFAULT_ID,
      ...data,
      updatedById: actor.id,
    },
    update: {
      ...data,
      updatedById: actor.id,
    },
  });

  await writeAudit(prisma, {
    actorId: actor.id,
    action: "ai.configuration.updated",
    entityType: "ai_configuration",
    entityId: updated.id,
    summary: `AI configuration updated (enabled=${updated.enabled}).`,
    metadata: {
      enabled: updated.enabled,
      chatProviderKey: updated.chatProviderKey,
      chatModel: updated.chatModel,
      embeddingProviderKey: updated.embeddingProviderKey,
      embeddingModel: updated.embeddingModel,
      embeddingDimensions: updated.embeddingDimensions,
      embeddingVersion: updated.embeddingVersion,
      // Never persist secrets here.
    },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });

  await recordAiUsage({
    actorId: actor.id,
    feature: "configure",
    provider: updated.chatProviderKey,
    model: updated.chatModel || updated.embeddingModel || "n/a",
    outcome: "success",
    metadata: { enabled: updated.enabled },
  });

  return updated;
}

/** Analytics aggregate for managers/admins — metadata only, no prompts. */
export async function getAiUsageSummary(actor: Actor, hours = 24) {
  assertPermission(actor, "ai.analytics");
  const since = new Date(Date.now() - hours * 60 * 60 * 1000);
  const rows = await prisma.aiUsageLog.groupBy({
    by: ["feature", "outcome", "provider"],
    where: { createdAt: { gte: since } },
    _count: { _all: true },
  });
  return { since, hours, rows };
}
