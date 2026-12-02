import "server-only";

import type { Actor } from "@/server/access/types";
import { prisma } from "@/server/db";
import { canReadInternalNotes } from "@/server/tickets/access";

type ActivityVisibilityRow = {
  action: string;
  summary: string;
  metadata: unknown;
};

function metadataRecord(metadata: unknown): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  return metadata as Record<string, unknown>;
}

function attachmentIdFromMetadata(metadata: unknown): string | null {
  const meta = metadataRecord(metadata);
  const id = meta?.attachmentId;
  return typeof id === "string" && id.length > 0 ? id : null;
}

function metadataMarksInternal(metadata: unknown): boolean | null {
  const meta = metadataRecord(metadata);
  if (!meta || !("isInternal" in meta)) return null;
  return Boolean(meta.isInternal);
}

/**
 * Server-side activity filter (TKT-01 / TKT-04 / Wave A.1).
 *
 * Classification order for attachment uploads (unauthorised viewers):
 * 1. metadata.isInternal when present
 * 2. ticket_attachments.is_internal via metadata.attachmentId (authoritative join)
 * 3. Wave A generic summary "Internal attachment uploaded."
 *
 * Does not hide public attachment activity. Does not mutate stored rows.
 * Rows with neither metadata.isInternal nor a resolvable attachmentId cannot be
 * proven internal from activity alone — those are reported as residual uncertainty.
 */
export async function filterTicketActivitiesForActor<T extends ActivityVisibilityRow>(
  actor: Actor,
  activities: T[],
): Promise<{ activities: T[]; unresolvedAttachmentActivities: number }> {
  if (canReadInternalNotes(actor)) {
    return { activities, unresolvedAttachmentActivities: 0 };
  }

  const attachmentIds = [
    ...new Set(
      activities
        .filter((activity) => activity.action === "ticket.attachment_uploaded")
        .map((activity) => attachmentIdFromMetadata(activity.metadata))
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const attachments =
    attachmentIds.length === 0
      ? []
      : await prisma.ticketAttachment.findMany({
          where: { id: { in: attachmentIds } },
          select: { id: true, isInternal: true },
        });
  const internalByAttachmentId = new Map(attachments.map((row) => [row.id, row.isInternal]));

  let unresolvedAttachmentActivities = 0;
  const filtered = activities.filter((activity) => {
    if (activity.action === "ticket.internal_note_added") return false;
    if (activity.action !== "ticket.attachment_uploaded") return true;

    if (/^Internal attachment uploaded/i.test(activity.summary)) return false;

    const marked = metadataMarksInternal(activity.metadata);
    if (marked === true) return false;
    if (marked === false) return true;

    const attachmentId = attachmentIdFromMetadata(activity.metadata);
    if (attachmentId && internalByAttachmentId.has(attachmentId)) {
      return !internalByAttachmentId.get(attachmentId);
    }

    // No reliable classifier — keep visible only if we cannot prove internal.
    // Count for residual-risk reporting; prefer not to hide public history blindly.
    unresolvedAttachmentActivities += 1;
    return true;
  });

  return { activities: filtered, unresolvedAttachmentActivities };
}
