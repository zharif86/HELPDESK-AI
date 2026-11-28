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

function openaiApiKey() {
  return process.env.OPENAI_API_KEY?.trim() ?? "";
}

/**
 * OpenAI-compatible chat adapter. Outbound HTTP is blocked unless
 * AI_ALLOW_EXTERNAL_PROVIDERS=true (Phase 3C default: blocked).
 */
export class OpenAiChatProvider implements AiChatProvider {
  readonly key = "openai" as const;
  readonly model: string;

  constructor(model: string) {
    this.model = model;
  }

  async isAvailable() {
    return Boolean(openaiApiKey()) && this.model.length > 0;
  }

  async chat(input: ChatRequest): Promise<ChatResult> {
    requireExternalAiCallsAllowed(this.key);
    if (!(await this.isAvailable())) {
      throw new AiError("OpenAI chat is not configured.", "unavailable", {
        provider: this.key,
        model: this.model,
      });
    }
    // Real HTTP client intentionally omitted while external calls are blocked.
    // When AI_ALLOW_EXTERNAL_PROVIDERS is approved, implement fetch against OpenAI here.
    void input;
    throw new AiError(
      "OpenAI chat adapter is not activated for outbound calls in this deployment.",
      "external_calls_blocked",
      { provider: this.key, model: this.model },
    );
  }
}

export class OpenAiEmbeddingProvider implements EmbeddingProvider {
  readonly key = "openai" as const;
  readonly model: string;
  readonly dimensions: number;
  readonly embeddingVersion: string;

  constructor(model: string, dimensions: number, embeddingVersion: string) {
    this.model = model;
    this.dimensions = dimensions;
    this.embeddingVersion = embeddingVersion;
  }

  async isAvailable() {
    return Boolean(openaiApiKey()) && this.model.length > 0;
  }

  async embed(input: EmbeddingRequest): Promise<EmbeddingResult> {
    requireExternalAiCallsAllowed(this.key);
    if (!(await this.isAvailable())) {
      throw new AiError("OpenAI embeddings are not configured.", "unavailable", {
        provider: this.key,
        model: this.model,
      });
    }
    void input;
    throw new AiError(
      "OpenAI embedding adapter is not activated for outbound calls in this deployment.",
      "external_calls_blocked",
      { provider: this.key, model: this.model },
    );
  }
}
