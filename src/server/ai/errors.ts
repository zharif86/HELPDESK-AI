import { AppError } from "@/server/errors";

export type AiErrorCode =
  | "unavailable"
  | "disabled"
  | "rate_limited"
  | "timeout"
  | "auth"
  | "invalid_request"
  | "provider_error"
  | "incompatible_embedding"
  | "external_calls_blocked"
  | "no_fallback";

export class AiError extends AppError {
  readonly code: AiErrorCode;
  readonly provider?: string;
  readonly model?: string;

  constructor(
    message: string,
    code: AiErrorCode,
    options?: { provider?: string; model?: string },
  ) {
    super(message);
    this.name = "AiError";
    this.code = code;
    this.provider = options?.provider;
    this.model = options?.model;
  }
}

/** Safe user-facing message — never include secrets. */
export function safeAiErrorMessage(error: unknown) {
  if (error instanceof AiError) return error.message;
  if (error instanceof Error && !/api[_-]?key|secret|bearer|authorization/i.test(error.message)) {
    return "The AI service could not complete this request.";
  }
  return "The AI service could not complete this request.";
}
