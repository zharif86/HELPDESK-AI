import "server-only";

import { AiError } from "@/server/ai/errors";

/**
 * Hard kill-switch for Phase 3C: even if an admin enables a real provider in
 * configuration, outbound HTTP to external AI vendors stays blocked until the
 * owner sets AI_ALLOW_EXTERNAL_PROVIDERS=true explicitly.
 */
export function areExternalAiCallsAllowed() {
  return process.env.AI_ALLOW_EXTERNAL_PROVIDERS?.trim().toLowerCase() === "true";
}

export function requireExternalAiCallsAllowed(provider: string) {
  if (!areExternalAiCallsAllowed()) {
    throw new AiError(
      `External AI provider calls are disabled (${provider}). Set AI_ALLOW_EXTERNAL_PROVIDERS=true only after owner approval.`,
      "external_calls_blocked",
      { provider },
    );
  }
}
