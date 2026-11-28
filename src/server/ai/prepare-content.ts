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
const PHONE_RE = /\b(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{2,4}\)?[-.\s]?)?\d{3,4}[-.\s]?\d{3,4}\b/g;

/** Strip common PII patterns from text before indexing or prompt assembly. */
export function minimisePersonalInformation(text: string) {
  return text
    .replace(EMAIL_RE, "[redacted-email]")
    .replace(PHONE_RE, "[redacted-phone]")
    .replace(/\bpassword\s*[:=]\s*\S+/gi, "password: [redacted]");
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
