import "server-only";

import { randomBytes } from "node:crypto";
import { assertPermission } from "@/server/access/guards";
import type { Actor } from "@/server/access/types";
import { writeAudit } from "@/server/audit";
import { prisma } from "@/server/db";
import { AppError, ForbiddenError } from "@/server/errors";
import {
  ATTACHMENT_MIME_EXTENSIONS,
  resolveAttachmentContent,
} from "@/server/files/content-type";
import { assertCanViewTicket, canReadInternalNotes } from "@/server/tickets/access";
import { getAttachmentStorage } from "@/server/storage";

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

export async function uploadTicketAttachment(
  actor: Actor,
  ticketId: string,
  file: File,
  options?: { isInternal?: boolean },
) {
  assertPermission(actor, "tickets.comment");
  if (options?.isInternal) assertPermission(actor, "tickets.internal_note");

  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new AppError("Ticket not found.");
  await assertCanViewTicket(actor, ticket);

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

  const isInternal = Boolean(options?.isInternal);
  const storageKey = `tickets/${ticketId}/${randomBytes(16).toString("hex")}.${extension}`;
  const storage = getAttachmentStorage();
  await storage.put({ storageKey, bytes, mimeType });

  let attachment;
  try {
    attachment = await prisma.$transaction(async (tx) => {
      const created = await tx.ticketAttachment.create({
        data: {
          ticketId,
          uploadedById: actor.id,
          originalName: file.name.slice(0, 180),
          storageKey,
          mimeType,
          sizeBytes: bytes.byteLength,
          isInternal,
        },
      });
      await tx.ticketActivity.create({
        data: {
          ticketId,
          actorId: actor.id,
          action: "ticket.attachment_uploaded",
          // Internal uploads must not embed originalName (TKT-01); authorised viewers still see metadata.isInternal.
          summary: isInternal
            ? "Internal attachment uploaded."
            : `Attachment uploaded: ${created.originalName}.`,
          metadata: { attachmentId: created.id, mimeType, isInternal },
        },
      });
      return created;
    });
  } catch (error) {
    // Wave B5: compensating delete if DB insert fails after disk write.
    await storage.remove(storageKey);
    throw error;
  }

  await writeAudit(prisma, {
    actorId: actor.id,
    action: "ticket.attachment_uploaded",
    entityType: "ticket",
    entityId: ticketId,
    summary: `Attachment added to ${ticket.number}.`,
    metadata: { attachmentId: attachment.id, mimeType, sizeBytes: attachment.sizeBytes },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });

  return attachment;
}

/** Delete ticket attachment: DB row first, then disk (Wave B5). */
export async function deleteTicketAttachment(actor: Actor, attachmentId: string) {
  assertPermission(actor, "tickets.comment");
  const attachment = await prisma.ticketAttachment.findUnique({
    where: { id: attachmentId },
    include: { ticket: true },
  });
  if (!attachment) throw new AppError("Attachment not found.");
  await assertCanViewTicket(actor, attachment.ticket);
  if (attachment.isInternal) assertPermission(actor, "tickets.internal_note");

  await prisma.ticketAttachment.delete({ where: { id: attachment.id } });
  await getAttachmentStorage().remove(attachment.storageKey);
  await writeAudit(prisma, {
    actorId: actor.id,
    action: "ticket.attachment_deleted",
    entityType: "ticket",
    entityId: attachment.ticketId,
    summary: `Attachment removed from ${attachment.ticket.number}.`,
    metadata: { attachmentId: attachment.id },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { id: attachment.id };
}

export async function listTicketAttachments(actor: Actor, ticketId: string) {
  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
  if (!ticket) throw new AppError("Ticket not found.");
  await assertCanViewTicket(actor, ticket);
  const includeInternal = canReadInternalNotes(actor);
  return prisma.ticketAttachment.findMany({
    where: {
      ticketId,
      ...(includeInternal ? {} : { isInternal: false }),
    },
    orderBy: { createdAt: "desc" },
    include: { uploadedBy: { select: { id: true, name: true } } },
  });
}

export async function openTicketAttachment(actor: Actor, attachmentId: string) {
  const attachment = await prisma.ticketAttachment.findUnique({
    where: { id: attachmentId },
    include: { ticket: true },
  });
  if (!attachment) throw new AppError("Attachment not found.");
  await assertCanViewTicket(actor, attachment.ticket);
  if (attachment.isInternal && !canReadInternalNotes(actor)) {
    throw new ForbiddenError("You cannot download this attachment.");
  }
  const opened = await getAttachmentStorage().open(attachment.storageKey);
  if (!opened.exists) throw new AppError("The file is no longer available.");
  return { attachment, absolutePath: opened.absolutePath };
}

export const ATTACHMENT_LIMITS = {
  maxBytes: MAX_BYTES,
  allowedMimeTypes: Object.keys(ATTACHMENT_MIME_EXTENSIONS),
};
