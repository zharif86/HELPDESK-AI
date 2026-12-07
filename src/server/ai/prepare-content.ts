import { createHash } from "node:crypto";

export type IndexableArticle = {
  id: string;
  number: string;
  title: string;
  locale: string;
  problemDescription: string;
  symptoms: string | null;
  possibleCauses: string | null;
  prerequisites: string | null;
  solutionSteps: string;
  warnings: string | null;
  escalationConditions: string | null;
  keywords: string | null;
  // Explicitly ignored for RAG v1 — attachments excluded.
  attachments?: unknown;
  author?: { email?: string | null; name?: string | null } | null;
  reviewer?: { email?: string | null; name?: string | null } | null;
};

export type PreparedChunk = {
  chunkIndex: number;
  section: string;
  content: string;
  contentHash: string;
};

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
/**
 * Phone-like sequences. Requires a leading + or a separator so bare IDs
 * (e.g. Knowledge Base KB-2026-000001) are not treated as phone numbers.
 */
const PHONE_RE =
  /(?:\+\d{1,3}[-.\s]*(?:\(?\d{1,4}\)?[-.\s]*)?\d{3,4}[-.\s]?\d{3,4}|\b0\d{1,3}[-.\s]\d{3,4}[-.\s]?\d{3,4}\b|\b01\d[-.\s]?\d{3,4}[-.\s]?\d{3,4}\b)/g;
/** Malaysian NRIC / MyKad style ######-##-#### (also without dashes). */
const MYKAD_RE = /\b\d{6}-?\d{2}-?\d{4}\b/g;
/** Preserve helpdesk / KB reference numbers across phone/id redaction. */
const REF_NUM_RE = /\b(?:KB|INC)-\d{4}-\d{6}\b/gi;
const BEARER_RE = /\b(?:Bearer|Token)\s+[A-Za-z0-9._\-+/=]{8,}\b/gi;
const API_KEY_RE =
  /\b(?:sk|pk|rk|api[_-]?key|access[_-]?token|secret[_-]?key|client[_-]?secret)\s*[:=]\s*['"]?[A-Za-z0-9_\-]{8,}['"]?/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const PASSWORD_ASSIGN_RE =
  /\b(?:password|passwd|pwd|kata\s*laluan|katalaluan)\s*[:=]\s*\S+/gi;
const OTP_ASSIGN_RE =
  /\b(?:otp|mfa|2fa|one[-\s]?time(?:\s+pass(?:word|code))?|verification\s*code)\s*[:=]?\s*\d{4,8}\b/gi;
const SESSION_COOKIE_RE = /\b(?:session(?:id|_id)?|sid)\s*[:=]\s*[A-Za-z0-9._\-]{8,}\b/gi;

/**
 * Pattern-based personal / secret minimisation for AI outbound and indexing paths.
 *
 * Detected / masked (best-effort regex):
 * - Email addresses → [redacted-email]
 * - Phone-like digit groups → [redacted-phone]
 * - MyKad / NRIC-like IDs → [redacted-id]
 * - Bearer/Token headers, API key assignments, JWT-shaped strings → [redacted-secret]
 * - Password / kata laluan assignments → password: [redacted]
 * - OTP / MFA numeric codes when labelled → [redacted-otp]
 * - Session id assignments → [redacted-session]
 *
 * Outside reliable detection (examples — not claimed covered):
 * - Free-text personal names without structure
 * - Internal account IDs that look like normal words / CUIDs in prose
 * - Partial secrets, encoded blobs, steganographic content
 * - Novel credential formats not matching the patterns above
 *
 * Does not use external PII services. Original persisted conversations are not rewritten.
 */
export function minimisePersonalInformation(text: string) {
  const refs: string[] = [];
  const withRefsHeld = text.replace(REF_NUM_RE, (match) => {
    const token = `__REF_${refs.length}__`;
    refs.push(match);
    return token;
  });
  const cleaned = withRefsHeld
    .replace(EMAIL_RE, "[redacted-email]")
    .replace(MYKAD_RE, "[redacted-id]")
    .replace(JWT_RE, "[redacted-secret]")
    .replace(BEARER_RE, "[redacted-secret]")
    .replace(API_KEY_RE, "[redacted-secret]")
    .replace(PASSWORD_ASSIGN_RE, "password: [redacted]")
    .replace(OTP_ASSIGN_RE, "[redacted-otp]")
    .replace(SESSION_COOKIE_RE, "[redacted-session]")
    .replace(PHONE_RE, "[redacted-phone]");
  return cleaned.replace(/__REF_(\d+)__/g, (_, index) => refs[Number(index)] ?? "");
}

/**
 * Central outbound sanitiser for provider-bound strings.
 * Alias kept explicit so call sites show intent (provider egress vs indexing).
 */
export function minimiseForAiProvider(text: string) {
  return minimisePersonalInformation(text);
}

function section(label: string, value: string | null | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return { section: label, body: minimisePersonalInformation(trimmed) };
}

/**
 * Build RAG chunks from published article fields only.
 * Omits author/reviewer identity and all attachment content (RAG v1 policy).
 */
export function prepareArticleChunks(article: IndexableArticle): PreparedChunk[] {
  const parts = [
    section("title", article.title),
    section("problem", article.problemDescription),
    section("symptoms", article.symptoms),
    section("causes", article.possibleCauses),
    section("prerequisites", article.prerequisites),
    section("solution", article.solutionSteps),
    section("warnings", article.warnings),
    section("escalation", article.escalationConditions),
    section("keywords", article.keywords),
  ].filter(Boolean) as Array<{ section: string; body: string }>;

  return parts.map((part, index) => {
    const content = `${article.number} — ${part.section}\n${part.body}`;
    return {
      chunkIndex: index,
      section: part.section,
      content,
      contentHash: createHash("sha256").update(content).digest("hex"),
    };
  });
}

/** Shape used when assembling provider prompts — never includes emails or attachments. */
export function serialiseArticleForProvider(article: IndexableArticle) {
  return {
    number: article.number,
    title: minimisePersonalInformation(article.title),
    locale: article.locale,
    problemDescription: minimisePersonalInformation(article.problemDescription),
    symptoms: article.symptoms ? minimisePersonalInformation(article.symptoms) : null,
    possibleCauses: article.possibleCauses ? minimisePersonalInformation(article.possibleCauses) : null,
    prerequisites: article.prerequisites ? minimisePersonalInformation(article.prerequisites) : null,
    solutionSteps: minimisePersonalInformation(article.solutionSteps),
    warnings: article.warnings ? minimisePersonalInformation(article.warnings) : null,
    escalationConditions: article.escalationConditions
      ? minimisePersonalInformation(article.escalationConditions)
      : null,
    keywords: article.keywords ? minimisePersonalInformation(article.keywords) : null,
  };
}
