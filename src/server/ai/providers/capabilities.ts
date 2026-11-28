import type { AiProviderKey, ProviderCapability } from "@/server/ai/types";

export const PROVIDER_CAPABILITIES: ProviderCapability[] = [
  {
    key: "disabled",
    kind: "both",
    displayName: "Disabled",
    requiresApiKey: false,
    supportsLocalBaseUrl: false,
  },
  {
    key: "mock",
    kind: "both",
    displayName: "Mock (tests / offline)",
    requiresApiKey: false,
    supportsLocalBaseUrl: false,
  },
  {
    key: "openai",
    kind: "both",
    displayName: "OpenAI",
    requiresApiKey: true,
    supportsLocalBaseUrl: false,
  },
  {
    key: "gemini",
    kind: "both",
    displayName: "Google Gemini",
    requiresApiKey: true,
    supportsLocalBaseUrl: false,
  },
  {
    key: "local_openai",
    kind: "both",
    displayName: "Local OpenAI-compatible",
    requiresApiKey: false,
    supportsLocalBaseUrl: true,
  },
];

export function getProviderCapability(key: AiProviderKey) {
  return PROVIDER_CAPABILITIES.find((item) => item.key === key) ?? null;
}

export function assertKnownProviderKey(key: string): asserts key is AiProviderKey {
  if (!PROVIDER_CAPABILITIES.some((item) => item.key === key)) {
    throw new Error(`Unknown AI provider key: ${key}`);
  }
}
