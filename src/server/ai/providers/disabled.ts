import "server-only";

import { AiError } from "@/server/ai/errors";
import type {
  AiChatProvider,
  ChatRequest,
  ChatResult,
  EmbeddingProvider,
  EmbeddingRequest,
  EmbeddingResult,
} from "@/server/ai/types";

export class DisabledChatProvider implements AiChatProvider {
  readonly key = "disabled" as const;
  readonly model = "";

  async isAvailable() {
    return false;
  }

  async chat(_input: ChatRequest): Promise<ChatResult> {
    throw new AiError("AI chat is disabled.", "disabled", { provider: "disabled" });
  }
}

export class DisabledEmbeddingProvider implements EmbeddingProvider {
  readonly key = "disabled" as const;
  readonly model = "";
  readonly dimensions: number;
  readonly embeddingVersion: string;

  constructor(dimensions = 32, embeddingVersion = "v1") {
    this.dimensions = dimensions;
    this.embeddingVersion = embeddingVersion;
  }

  async isAvailable() {
    return false;
  }

  async embed(_input: EmbeddingRequest): Promise<EmbeddingResult> {
    throw new AiError("AI embeddings are disabled.", "disabled", { provider: "disabled" });
  }
}
