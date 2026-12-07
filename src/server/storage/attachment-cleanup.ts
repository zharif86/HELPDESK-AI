import "server-only";

import { assertPermission } from "@/server/access/guards";
import type { Actor } from "@/server/access/types";
import { writeAudit } from "@/server/audit";
import { prisma } from "@/server/db";
import { AppError, ForbiddenError } from "@/server/errors";
import { logger } from "@/server/logger";
import { getAttachmentStorage } from "@/server/storage";

async function isStorageKeyReferenced(storageKey: string) {
  const [ticketHit, knowledgeHit] = await Promise.all([
    prisma.ticketAttachment.findFirst({ where: { storageKey }, select: { id: true } }),
    prisma.knowledgeArticleAttachment.findFirst({ where: { storageKey }, select: { id: true } }),
  ]);
  return Boolean(ticketHit || knowledgeHit);
}

async function enqueueCleanupJob(input: {
  storageKey: string;
  parentType: "ticket" | "knowledge_article";
  parentId: string;
  lastError: string | null;
}) {
  return prisma.attachmentCleanupJob.create({
    data: {
      storageKey: input.storageKey,
      parentType: input.parentType,
      parentId: input.parentId,
      status: "PENDING",
      attempts: 0,
      lastError: input.lastError?.slice(0, 400) ?? null,
    },
  });
}

/**
 * Remove physical files only when no live DB row references the key.
 * Failures are recorded on the durable cleanup queue for retry.
 */
export async function cleanupUnreferencedStorageKeys(input: {
  storageKeys: string[];
  parentType: "ticket" | "knowledge_article";
  parentId: string;
}) {
  const storage = getAttachmentStorage();
  const results: Array<{ storageKey: string; outcome: "removed" | "skipped_referenced" | "queued" }> = [];

  for (const storageKey of [...new Set(input.storageKeys)]) {
    if (await isStorageKeyReferenced(storageKey)) {
      results.push({ storageKey, outcome: "skipped_referenced" });
      continue;
    }
    try {
      await storage.remove(storageKey);
      results.push({ storageKey, outcome: "removed" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "remove_failed";
      await enqueueCleanupJob({
        storageKey,
        parentType: input.parentType,
        parentId: input.parentId,
        lastError: message,
      });
      logger.warn("attachment.cleanup_queued", {
        storageKey,
        parentType: input.parentType,
        parentId: input.parentId,
        error: message.slice(0, 120),
      });
      results.push({ storageKey, outcome: "queued" });
    }
  }
  return results;
}

/** Retry PENDING/FAILED cleanup jobs. Never removes a still-referenced key. */
export async function retryAttachmentCleanupJobs(limit = 50) {
  const jobs = await prisma.attachmentCleanupJob.findMany({
    where: { status: { in: ["PENDING", "FAILED"] } },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  const storage = getAttachmentStorage();
  const outcomes = [];

  for (const job of jobs) {
    if (await isStorageKeyReferenced(job.storageKey)) {
      const updated = await prisma.attachmentCleanupJob.update({
        where: { id: job.id },
        data: {
          status: "DONE",
          completedAt: new Date(),
          lastError: "skipped_still_referenced",
          attempts: { increment: 1 },
        },
      });
      outcomes.push({ id: updated.id, outcome: "skipped_referenced" as const });
      continue;
    }
    try {
      await storage.remove(job.storageKey);
      const updated = await prisma.attachmentCleanupJob.update({
        where: { id: job.id },
        data: {
          status: "DONE",
          completedAt: new Date(),
          lastError: null,
          attempts: { increment: 1 },
        },
      });
      outcomes.push({ id: updated.id, outcome: "removed" as const });
    } catch (error) {
      const message = error instanceof Error ? error.message : "remove_failed";
      const updated = await prisma.attachmentCleanupJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          lastError: message.slice(0, 400),
          attempts: { increment: 1 },
        },
      });
      outcomes.push({ id: updated.id, outcome: "failed" as const });
    }
  }
  return outcomes;
}

function assertDestructivePurgeAllowed(actor: Actor) {
  // No new permissions — restrict hard purge to system administrators.
  if (!actor.roleKeys.includes("SYSTEM_ADMIN")) {
    throw new ForbiddenError("Only a system administrator can permanently delete this record.");
  }
}

/**
 * Hard-delete a ticket after snapshotting attachment keys.
 * Prisma CASCADE removes attachment rows; physical files are cleaned afterward.
 */
export async function purgeTicketWithAttachments(actor: Actor, ticketId: string) {
  assertDestructivePurgeAllowed(actor);
  assertPermission(actor, "tickets.read");

  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: { attachments: { select: { id: true, storageKey: true } } },
  });
  if (!ticket) throw new AppError("Ticket not found.");

  const storageKeys = ticket.attachments.map((row) => row.storageKey);

  await prisma.ticket.delete({ where: { id: ticket.id } });

  const cleanup = await cleanupUnreferencedStorageKeys({
    storageKeys,
    parentType: "ticket",
    parentId: ticket.id,
  });

  await writeAudit(prisma, {
    actorId: actor.id,
    action: "ticket.purged",
    entityType: "ticket",
    entityId: ticket.id,
    summary: `Permanently deleted ticket ${ticket.number}.`,
    metadata: {
      ticketNumber: ticket.number,
      attachmentCount: storageKeys.length,
      cleanup,
    },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });

  return { ticketId: ticket.id, storageKeys, cleanup };
}

/**
 * Hard-delete a knowledge article after snapshotting attachment keys.
 * Soft-delete (deletedAt) is unchanged and does not remove files.
 */
export async function purgeKnowledgeArticleWithAttachments(actor: Actor, articleId: string) {
  assertDestructivePurgeAllowed(actor);
  assertPermission(actor, "knowledge.archive");

  const article = await prisma.knowledgeArticle.findUnique({
    where: { id: articleId },
    include: { attachments: { select: { id: true, storageKey: true } } },
  });
  if (!article) throw new AppError("Article not found.");

  const storageKeys = article.attachments.map((row) => row.storageKey);

  // Remove retrieval index rows before parent delete (FK also cascades).
  await prisma.documentEmbedding.deleteMany({
    where: { chunk: { articleId: article.id } },
  });
  await prisma.documentChunk.deleteMany({ where: { articleId: article.id } });

  await prisma.knowledgeArticle.delete({ where: { id: article.id } });

  const cleanup = await cleanupUnreferencedStorageKeys({
    storageKeys,
    parentType: "knowledge_article",
    parentId: article.id,
  });

  await writeAudit(prisma, {
    actorId: actor.id,
    action: "knowledge_article.purged",
    entityType: "knowledge_article",
    entityId: article.id,
    summary: `Permanently deleted knowledge article ${article.number}.`,
    metadata: {
      articleNumber: article.number,
      attachmentCount: storageKeys.length,
      cleanup,
    },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });

  return { articleId: article.id, storageKeys, cleanup };
}
