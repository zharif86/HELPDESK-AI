import "server-only";

import { AiError } from "@/server/ai/errors";
import { DisabledChatProvider, DisabledEmbeddingProvider } from "@/server/ai/providers/disabled";
import { GeminiChatProvider, GeminiEmbeddingProvider } from "@/server/ai/providers/gemini";
import { LocalOpenAiChatProvider, LocalOpenAiEmbeddingProvider } from "@/server/ai/providers/local-openai";
import { MockChatProvider, MockEmbeddingProvider } from "@/server/ai/providers/mock";
import { OpenAiChatProvider, OpenAiEmbeddingProvider } from "@/server/ai/providers/openai";
import type { AiChatProvider, AiProviderKey, EmbeddingProvider } from "@/server/ai/types";

export type ProviderSelection = {
  enabled: boolean;
  chatProviderKey: AiProviderKey;
  chatModel: string;
  embeddingProviderKey: AiProviderKey;
  embeddingModel: string;
  embeddingDimensions: number;
  embeddingVersion: string;
};

/**
 * Explicit routing only — never substitutes another vendor when the selected
 * provider is unavailable or misconfigured.
 */
export function createChatProvider(selection: ProviderSelection): AiChatProvider {
  if (!selection.enabled || selection.chatProviderKey === "disabled") {
    return new DisabledChatProvider();
  }
  switch (selection.chatProviderKey) {
    case "mock":
      return new MockChatProvider(selection.chatModel || "mock-chat-v1");
    case "openai":
      return new OpenAiChatProvider(selection.chatModel);
    case "gemini":
      return new GeminiChatProvider(selection.chatModel);
    case "local_openai":
      return new LocalOpenAiChatProvider(selection.chatModel);
    default:
      throw new AiError("Unsupported chat provider.", "invalid_request", {
        provider: selection.chatProviderKey,
      });
  }
}

export function createEmbeddingProvider(selection: ProviderSelection): EmbeddingProvider {
  if (!selection.enabled || selection.embeddingProviderKey === "disabled") {
    return new DisabledEmbeddingProvider(selection.embeddingDimensions, selection.embeddingVersion);
  }
  const model = selection.embeddingModel;
  const dimensions = selection.embeddingDimensions;
  const version = selection.embeddingVersion;
  switch (selection.embeddingProviderKey) {
    case "mock":
      return new MockEmbeddingProvider(model || "mock-embed-v1", dimensions, version);
    case "openai":
      return new OpenAiEmbeddingProvider(model, dimensions, version);
    case "gemini":
      return new GeminiEmbeddingProvider(model, dimensions, version);
    case "local_openai":
      return new LocalOpenAiEmbeddingProvider(model, dimensions, version);
    default:
      throw new AiError("Unsupported embedding provider.", "invalid_request", {
        provider: selection.embeddingProviderKey,
      });
  }
}
