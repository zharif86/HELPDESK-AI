import type { KnowledgeArticleStatus } from "@/generated/prisma/client";

/** Controlled article lifecycle. Validated on the server before any status write. */
export const KNOWLEDGE_TRANSITIONS: Record<
  KnowledgeArticleStatus,
  readonly KnowledgeArticleStatus[]
> = {
  DRAFT: ["IN_REVIEW", "ARCHIVED"],
  IN_REVIEW: ["APPROVED", "DRAFT"],
  APPROVED: ["PUBLISHED", "DRAFT"],
  PUBLISHED: ["ARCHIVED"],
  ARCHIVED: ["DRAFT"],
};

export function canTransitionKnowledge(
  from: KnowledgeArticleStatus,
  to: KnowledgeArticleStatus,
) {
  return KNOWLEDGE_TRANSITIONS[from].includes(to);
}
