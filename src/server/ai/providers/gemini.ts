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

function geminiApiKey() {
  return process.env.GEMINI_API_KEY?.trim() ?? "";
}

export class GeminiChatProvider implements AiChatProvider {
  readonly key = "gemini" as const;
  readonly model: string;

  constructor(model: string) {
    this.model = model;
  }

  async isAvailable() {
    return Boolean(geminiApiKey()) && this.model.length > 0;
  }

  async chat(input: ChatRequest): Promise<ChatResult> {
    requireExternalAiCallsAllowed(this.key);
    if (!(await this.isAvailable())) {
      throw new AiError("Gemini chat is not configured.", "unavailable", {
        provider: this.key,
        model: this.model,
      });
    }
    void input;
    throw new AiError(
      "Gemini chat adapter is not activated for outbound calls in this deployment.",
      "external_calls_blocked",
      { provider: this.key, model: this.model },
    );
  }
}

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly key = "gemini" as const;
  readonly model: string;
  readonly dimensions: number;
  readonly embeddingVersion: string;

  constructor(model: string, dimensions: number, embeddingVersion: string) {
    this.model = model;
    this.dimensions = dimensions;
    this.embeddingVersion = embeddingVersion;
  }

  async isAvailable() {
    return Boolean(geminiApiKey()) && this.model.length > 0;
  }

  async embed(input: EmbeddingRequest): Promise<EmbeddingResult> {
    requireExternalAiCallsAllowed(this.key);
    if (!(await this.isAvailable())) {
      throw new AiError("Gemini embeddings are not configured.", "unavailable", {
        provider: this.key,
        model: this.model,
      });
    }
    void input;
    throw new AiError(
      "Gemini embedding adapter is not activated for outbound calls in this deployment.",
      "external_calls_blocked",
      { provider: this.key, model: this.model },
    );
  }
}
