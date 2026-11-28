import "server-only";

import { AiError } from "@/server/ai/errors";
import { requireExternalAiCallsAllowed } from "@/server/ai/external-guard";
import type {
  AiChatProvider,
  ChatRequest,
  ChatResult,
  EmbeddingProvider,
  EmbeddingRequest,
  EmbeddingResult,
} from "@/server/ai/types";

function localBaseUrl() {
  return process.env.LOCAL_AI_BASE_URL?.trim() ?? "";
}

function localApiKey() {
  return process.env.LOCAL_AI_API_KEY?.trim() ?? "";
}

/** OpenAI-compatible local / self-hosted gateway. */
export class LocalOpenAiChatProvider implements AiChatProvider {
  readonly key = "local_openai" as const;
  readonly model: string;

  constructor(model: string) {
    this.model = model;
  }

  async isAvailable() {
    return Boolean(localBaseUrl()) && this.model.length > 0;
  }

  async chat(input: ChatRequest): Promise<ChatResult> {
    // Local gateways may still leave the organisation; keep the same kill-switch.
    requireExternalAiCallsAllowed(this.key);
    if (!(await this.isAvailable())) {
      throw new AiError("Local AI chat is not configured.", "unavailable", {
        provider: this.key,
        model: this.model,
      });
    }
    void input;
    void localApiKey;
    throw new AiError(
      "Local OpenAI-compatible chat adapter is not activated for outbound calls in this deployment.",
      "external_calls_blocked",
      { provider: this.key, model: this.model },
    );
  }
}

export class LocalOpenAiEmbeddingProvider implements EmbeddingProvider {
  readonly key = "local_openai" as const;
  readonly model: string;
  readonly dimensions: number;
  readonly embeddingVersion: string;

  constructor(model: string, dimensions: number, embeddingVersion: string) {
    this.model = model;
    this.dimensions = dimensions;
    this.embeddingVersion = embeddingVersion;
  }

  async isAvailable() {
    return Boolean(localBaseUrl()) && this.model.length > 0;
  }

  async embed(input: EmbeddingRequest): Promise<EmbeddingResult> {
    requireExternalAiCallsAllowed(this.key);
    if (!(await this.isAvailable())) {
      throw new AiError("Local AI embeddings are not configured.", "unavailable", {
        provider: this.key,
        model: this.model,
      });
    }
    void input;
    throw new AiError(
      "Local OpenAI-compatible embedding adapter is not activated for outbound calls in this deployment.",
      "external_calls_blocked",
      { provider: this.key, model: this.model },
    );
  }
}
