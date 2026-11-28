import "server-only";

import { randomBytes } from "node:crypto";
import { assertPermission } from "@/server/access/guards";
import { hasPermission } from "@/server/access/catalog";
import type { Actor } from "@/server/access/types";
import { writeAudit } from "@/server/audit";
import { prisma } from "@/server/db";
import { AppError, ForbiddenError } from "@/server/errors";
import { canMutateKnowledgeAttachments } from "@/server/knowledge/attachment-policy";
import { getAttachmentStorage } from "@/server/storage";
import { getKnowledgeArticle } from "@/server/services/knowledge-article-service";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED: Record<string, string[]> = {
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/webp": ["webp"],
  "application/pdf": ["pdf"],
  "text/plain": ["txt", "log"],
};

function extensionFor(name: string) {
  const parts = name.toLowerCase().split(".");
  return parts.length > 1 ? parts.at(-1)! : "";
}

function sniffMime(bytes: Uint8Array, fallback: string) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return "application/pdf";
  }
  if (fallback === "text/plain" || fallback.startsWith("text/plain")) return "text/plain";
  return fallback.split(";")[0]?.trim() ?? fallback;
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
  const mimeType = sniffMime(bytes, file.type || "application/octet-stream");
  const allowedExt = ALLOWED[mimeType];
  if (!allowedExt) throw new AppError("That file type is not allowed.");
  const extension = extensionFor(file.name);
  if (!allowedExt.includes(extension)) {
    throw new AppError("The file extension does not match an allowed type.");
  }

  const storageKey = `knowledge/${articleId}/${randomBytes(16).toString("hex")}.${extension}`;
  await getAttachmentStorage().put({ storageKey, bytes, mimeType });

  const created = await prisma.knowledgeArticleAttachment.create({
    data: {
      articleId,
      uploadedById: actor.id,
      originalName: file.name.slice(0, 180),
      storageKey,
      mimeType,
      sizeBytes: bytes.byteLength,
    },
  });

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

  await getAttachmentStorage().remove(attachment.storageKey);
  await prisma.knowledgeArticleAttachment.delete({ where: { id: attachmentId } });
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
  allowedMimeTypes: Object.keys(ALLOWED),
};
