import "server-only";

import { randomBytes } from "node:crypto";
import { assertPermission } from "@/server/access/guards";
import { hasPermission } from "@/server/access/catalog";
import type { Actor } from "@/server/access/types";
import { writeAudit } from "@/server/audit";
import { prisma } from "@/server/db";
import { AppError, ForbiddenError } from "@/server/errors";
import {
  ATTACHMENT_MIME_EXTENSIONS,
  resolveAttachmentContent,
} from "@/server/files/content-type";
import { canMutateKnowledgeAttachments } from "@/server/knowledge/attachment-policy";
import { getAttachmentStorage } from "@/server/storage";
import { getKnowledgeArticle } from "@/server/services/knowledge-article-service";

const MAX_BYTES = 5 * 1024 * 1024;

function mapContentError(error: unknown): never {
  if (error instanceof Error) {
    if (error.message === "EXTENSION_MISMATCH") {
      throw new AppError("The file extension does not match the detected file content.");
    }
    if (error.message === "UNSUPPORTED_CONTENT") {
      throw new AppError("That file type is not allowed.");
    }
  }
  throw error;
}

export async function uploadKnowledgeAttachment(actor: Actor, articleId: string, file: File) {
  assertPermission(actor, "knowledge.update");
  const article = await getKnowledgeArticle(actor, articleId);
  if (!canMutateKnowledgeAttachments(article.status)) {
    throw new AppError("Attachments can only be changed while the article is in draft.");
  }

  if (!file || typeof file.arrayBuffer !== "function") {
    throw new AppError("Choose a file to upload.");
  }
  if (file.size <= 0) throw new AppError("The file is empty.");
  if (file.size > MAX_BYTES) throw new AppError("Files must be 5 MB or smaller.");

  const bytes = new Uint8Array(await file.arrayBuffer());
  const resolved = (() => {
    try {
      return resolveAttachmentContent(bytes, file.name);
    } catch (error) {
      return mapContentError(error);
    }
  })();
  const { mimeType, extension } = resolved;

  const storageKey = `knowledge/${articleId}/${randomBytes(16).toString("hex")}.${extension}`;
  const storage = getAttachmentStorage();
  await storage.put({ storageKey, bytes, mimeType });

  let created;
  try {
    created = await prisma.knowledgeArticleAttachment.create({
      data: {
        articleId,
        uploadedById: actor.id,
        originalName: file.name.slice(0, 180),
        storageKey,
        mimeType,
        sizeBytes: bytes.byteLength,
      },
    });
  } catch (error) {
    await storage.remove(storageKey);
    throw error;
  }

  await writeAudit(prisma, {
    actorId: actor.id,
    action: "knowledge_article.attachment_uploaded",
    entityType: "knowledge_article",
    entityId: articleId,
    summary: `Attachment added to ${article.number}.`,
    metadata: { attachmentId: created.id, mimeType, sizeBytes: created.sizeBytes },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });

  return created;
}

export async function listKnowledgeAttachments(actor: Actor, articleId: string) {
  await getKnowledgeArticle(actor, articleId);
  return prisma.knowledgeArticleAttachment.findMany({
    where: { articleId },
    orderBy: { createdAt: "desc" },
    include: { uploadedBy: { select: { id: true, name: true } } },
  });
}

export async function openKnowledgeAttachment(actor: Actor, attachmentId: string) {
  const attachment = await prisma.knowledgeArticleAttachment.findUnique({
    where: { id: attachmentId },
    include: { article: true },
  });
  if (!attachment || attachment.article.deletedAt) {
    throw new AppError("Attachment not found.");
  }
  // Reuse article visibility rules.
  await getKnowledgeArticle(actor, attachment.articleId);

  const opened = await getAttachmentStorage().open(attachment.storageKey);
  if (!opened.exists) throw new AppError("The file is no longer available.");
  return { attachment, absolutePath: opened.absolutePath };
}

export async function deleteKnowledgeAttachment(actor: Actor, attachmentId: string) {
  assertPermission(actor, "knowledge.update");
  const attachment = await prisma.knowledgeArticleAttachment.findUnique({
    where: { id: attachmentId },
    include: { article: true },
  });
  if (!attachment || attachment.article.deletedAt) {
    throw new AppError("Attachment not found.");
  }
  if (!canMutateKnowledgeAttachments(attachment.article.status)) {
    throw new AppError("Attachments can only be changed while the article is in draft.");
  }
  if (!hasPermission(actor.permissions, "knowledge.update")) {
    throw new ForbiddenError();
  }

  // Wave B5: delete DB row first so a failed disk remove cannot leave an unreferenced claim;
  // missing files are tolerated by open(); orphan reporter can list leftover disk objects.
  await prisma.knowledgeArticleAttachment.delete({ where: { id: attachmentId } });
  await getAttachmentStorage().remove(attachment.storageKey);
  await writeAudit(prisma, {
    actorId: actor.id,
    action: "knowledge_article.attachment_deleted",
    entityType: "knowledge_article",
    entityId: attachment.articleId,
    summary: `Attachment removed from ${attachment.article.number}.`,
    metadata: { attachmentId },
  });
}

export const KNOWLEDGE_ATTACHMENT_LIMITS = {
  maxBytes: MAX_BYTES,
  allowedMimeTypes: Object.keys(ATTACHMENT_MIME_EXTENSIONS),
};
