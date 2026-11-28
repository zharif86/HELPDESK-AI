export type AiProviderKey = "disabled" | "mock" | "openai" | "gemini" | "local_openai";

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type RetrievedContextItem = {
  articleId: string;
  number: string;
  title: string;
  excerpt: string;
  score: number;
  locale: string;
};

export type ChatRequest = {
  messages: ChatMessage[];
  contextPack?: RetrievedContextItem[];
  timeoutMs: number;
};

export type ChatResult = {
  text: string;
  provider: AiProviderKey;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
};

export type EmbeddingRequest = {
  texts: string[];
  timeoutMs: number;
};

export type EmbeddingResult = {
  vectors: number[][];
  provider: AiProviderKey;
  model: string;
  dimensions: number;
  embeddingVersion: string;
};

export type ProviderCapability = {
  key: AiProviderKey;
  kind: "chat" | "embedding" | "both";
  displayName: string;
  requiresApiKey: boolean;
  supportsLocalBaseUrl: boolean;
};

export interface AiChatProvider {
  readonly key: AiProviderKey;
  readonly model: string;
  isAvailable(): Promise<boolean>;
  chat(input: ChatRequest): Promise<ChatResult>;
}

export interface EmbeddingProvider {
  readonly key: AiProviderKey;
  readonly model: string;
  readonly dimensions: number;
  readonly embeddingVersion: string;
  isAvailable(): Promise<boolean>;
  embed(input: EmbeddingRequest): Promise<EmbeddingResult>;
}
