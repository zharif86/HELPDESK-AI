import "server-only";

import { assertPermission } from "@/server/access/guards";
import type { Actor } from "@/server/access/types";
import { AiError } from "@/server/ai/errors";
import { createChatProvider } from "@/server/ai/providers/factory";
import { assertAiRateLimit } from "@/server/ai/rate-limit";
import type { ChatMessage } from "@/server/ai/types";
import { newAiRequestId, recordAiUsage } from "@/server/ai/usage";
import {
  ensureAiConfigurationRow,
  getProviderSelection,
} from "@/server/services/ai-configuration-service";
import {
  sanitiseAssistantOutput,
  sanitiseOutboundContextPack,
  sanitiseOutboundHistory,
  sanitiseOutboundQuestion,
} from "@/server/ai/outbound-sanitise";
import { TROUBLESHOOTING_SYSTEM_PROMPT } from "@/server/ai/prompts";
import { retrieveKnowledgeForRag } from "@/server/services/ai-retrieval-service";

/**
 * Server-side grounded answer foundation used by Phase 3D conversations.
 * Uses configured chat provider only — never silent fallback to another vendor.
 */
export async function generateGroundedAnswer(
  actor: Actor,
  question: string,
  history: ChatMessage[] = [],
) {
  assertPermission(actor, "ai.use");
  const requestId = newAiRequestId();
  const started = Date.now();
  const config = await ensureAiConfigurationRow();
  const selection = await getProviderSelection();

  if (!selection.enabled) {
    throw new AiError("AI is disabled.", "disabled");
  }

  await assertAiRateLimit({
    actorId: actor.id,
    limitPerHour: config.maxRequestsPerUserPerHour,
    feature: "chat",
    provider: selection.chatProviderKey,
    model: selection.chatModel || "n/a",
  });

  const { items } = await retrieveKnowledgeForRag(actor, question);
  // Provider egress only — persisted conversation messages stay as originally stored.
  const outboundHistory = sanitiseOutboundHistory(history);
  const outboundQuestion = sanitiseOutboundQuestion(question);
  const outboundContext = sanitiseOutboundContextPack(items);
  const chat = createChatProvider(selection);
  if (!(await chat.isAvailable())) {
    await recordAiUsage({
      requestId,
      actorId: actor.id,
      feature: "chat",
      provider: selection.chatProviderKey,
      model: selection.chatModel || "n/a",
      outcome: "unavailable",
      errorCode: "unavailable",
      latencyMs: Date.now() - started,
      sourceRefs: items.map((item) => item.number),
    });
    throw new AiError("Chat provider is unavailable.", "unavailable", {
      provider: selection.chatProviderKey,
      model: selection.chatModel,
    });
  }

  try {
    const result = await chat.chat({
      messages: [
        {
          role: "system",
          content: TROUBLESHOOTING_SYSTEM_PROMPT,
        },
        ...outboundHistory,
        { role: "user", content: outboundQuestion },
      ],
      contextPack: outboundContext,
      timeoutMs: config.requestTimeoutMs,
    });

    await recordAiUsage({
      requestId,
      actorId: actor.id,
      feature: "chat",
      provider: result.provider,
      model: result.model,
      outcome: "success",
      latencyMs: Date.now() - started,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      sourceRefs: items.map((item) => item.number),
    });

    return {
      requestId,
      text: sanitiseAssistantOutput(result.text),
      provider: result.provider,
      model: result.model,
      sources: items,
    };
  } catch (error) {
    if (error instanceof AiError) {
      await recordAiUsage({
        requestId,
        actorId: actor.id,
        feature: "chat",
        provider: error.provider ?? selection.chatProviderKey,
        model: error.model ?? selection.chatModel ?? "n/a",
        outcome: error.code === "rate_limited" ? "rate_limited" : "error",
        errorCode: error.code,
        latencyMs: Date.now() - started,
        sourceRefs: items.map((item) => item.number),
      });
      throw error;
    }
    await recordAiUsage({
      requestId,
      actorId: actor.id,
      feature: "chat",
      provider: selection.chatProviderKey,
      model: selection.chatModel || "n/a",
      outcome: "error",
      errorCode: "provider_error",
      latencyMs: Date.now() - started,
      sourceRefs: items.map((item) => item.number),
    });
    throw new AiError("The configured chat provider failed.", "provider_error", {
      provider: selection.chatProviderKey,
      model: selection.chatModel,
    });
  }
}
