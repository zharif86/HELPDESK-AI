import "server-only";

import { createHash } from "node:crypto";
import type {
  AiChatProvider,
  ChatRequest,
  ChatResult,
  EmbeddingProvider,
  EmbeddingRequest,
  EmbeddingResult,
} from "@/server/ai/types";

/** Deterministic unit-length pseudo-embedding for tests (no network). */
export function mockEmbedText(text: string, dimensions: number): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  const tokens = text.toLowerCase().split(/\W+/).filter(Boolean);
  for (const token of tokens) {
    const digest = createHash("sha256").update(token).digest();
    for (let i = 0; i < dimensions; i += 1) {
      vector[i]! += (digest[i % digest.length]! / 255) * 2 - 1;
    }
  }
  if (tokens.length === 0) {
    vector[0] = 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / norm);
}

export class MockChatProvider implements AiChatProvider {
  readonly key = "mock" as const;
  readonly model: string;

  constructor(model = "mock-chat-v1") {
    this.model = model;
  }

  async isAvailable() {
    return true;
  }

  async chat(input: ChatRequest): Promise<ChatResult> {
    const sources = (input.contextPack ?? [])
      .map((item) => item.number)
      .filter(Boolean);
    const lastUser = [...input.messages].reverse().find((message) => message.role === "user");
    const text = sources.length
      ? `Mock answer for “${lastUser?.content ?? ""}”. Sources: ${sources.join(", ")}.`
      : `Mock answer for “${lastUser?.content ?? ""}”. No Knowledge Base sources matched.`;
    return {
      text,
      provider: this.key,
      model: this.model,
      inputTokens: input.messages.reduce((n, message) => n + message.content.length, 0),
      outputTokens: text.length,
    };
  }
}

export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly key = "mock" as const;
  readonly model: string;
  readonly dimensions: number;
  readonly embeddingVersion: string;

  constructor(model = "mock-embed-v1", dimensions = 32, embeddingVersion = "v1") {
    this.model = model;
    this.dimensions = dimensions;
    this.embeddingVersion = embeddingVersion;
  }

  async isAvailable() {
    return true;
  }

  async embed(input: EmbeddingRequest): Promise<EmbeddingResult> {
    return {
      vectors: input.texts.map((text) => mockEmbedText(text, this.dimensions)),
      provider: this.key,
      model: this.model,
      dimensions: this.dimensions,
      embeddingVersion: this.embeddingVersion,
    };
  }
}
