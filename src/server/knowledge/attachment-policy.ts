import type { KnowledgeArticleStatus } from "@/generated/prisma/client";

/** Attachments may be uploaded or deleted only while the article is a draft (KB-R02). */
export function canMutateKnowledgeAttachments(status: KnowledgeArticleStatus) {
  return status === "DRAFT";
}
