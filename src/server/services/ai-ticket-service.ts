import "server-only";

import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import { assertPermission } from "@/server/access/guards";
import type { Actor } from "@/server/access/types";
import { assertOwnsConversation, assertCanUseAi } from "@/server/ai/conversation-access";
import { writeAudit } from "@/server/audit";
import { prisma } from "@/server/db";
import { AppError, ForbiddenError, isUniqueViolation } from "@/server/errors";
import { resolvePriority } from "@/server/services/priority-service";
import { createTicket } from "@/server/services/ticket-service";
import {
  confirmAiTicketSchema,
  prepareAiTicketDraftSchema,
} from "@/server/validators/ai-ticket";
import { zodFieldErrors } from "@/server/validators/common";

/** SUBMITTING older than this with no ticket may be marked FAILED for safe retry. */
export const AI_TICKET_SUBMITTING_STALE_MS = 2 * 60 * 1000;

type DraftPayload = {
  title: string;
  description: string;
  categoryId: string;
  subcategoryId: string | null;
  impact: "HIGH" | "MEDIUM" | "LOW";
  urgency: "HIGH" | "MEDIUM" | "LOW";
  affectedEquipment: string | null;
  assetTag: string | null;
  incidentLocationId: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  knowledgeRefs: string[];
  suggestedPriority: string;
};

type ConfirmResult = {
  duplicate: boolean;
  ticketId: string;
  ticketNumber: string;
  status: string;
  title: string;
};

function parseConfirm(input: unknown) {
  try {
    return confirmAiTicketSchema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError("Check the ticket draft."), {
        fieldErrors: zodFieldErrors(error),
      });
    }
    throw error;
  }
}

function buildTroubleshootingSummary(
  messages: Array<{ role: string; content: string; status: string }>,
  knowledgeRefs: string[],
) {
  const lines: string[] = ["AI Assistant troubleshooting summary", ""];
  const relevant = messages
    .filter((message) => message.status === "COMPLETE")
    .slice(-8);
  for (const message of relevant) {
    const label = message.role === "USER" ? "User" : "Assistant";
    const clipped = message.content.replace(/\s+/g, " ").trim().slice(0, 400);
    lines.push(`${label}: ${clipped}`);
  }
  if (knowledgeRefs.length) {
    lines.push("", `Knowledge Base references: ${knowledgeRefs.join(", ")}`);
  }
  lines.push("", "Outcome: User requested further assistance via Helpdesk ticket.");
  return lines.join("\n").slice(0, 6000);
}

async function suggestCategoryId(text: string) {
  const categories = await prisma.ticketCategory.findMany({
    where: { isActive: true, parentId: null },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  if (categories.length === 0) return null;
  const haystack = text.toLowerCase();
  const scored = categories.map((category) => {
    const tokens = `${category.code} ${category.name} ${category.description ?? ""}`.toLowerCase();
    let score = 0;
    for (const word of tokens.split(/\W+/).filter((item) => item.length > 3)) {
      if (haystack.includes(word)) score += 1;
    }
    return { category, score };
  });
  scored.sort((a, b) => b.score - a.score);
  if (scored[0] && scored[0].score > 0) return scored[0].category.id;
  return categories[0]!.id;
}

async function findTicketByIdempotencyKey(idempotencyKey: string) {
  return prisma.ticket.findUnique({
    where: { aiIdempotencyKey: idempotencyKey },
  });
}

async function finalizeSubmission(
  actor: Actor,
  submissionId: string,
  ticket: { id: string; number: string; status: string; title: string },
  idempotencyKey: string,
  conversationId: string,
  options?: { reconciled?: boolean; duplicate?: boolean },
): Promise<ConfirmResult> {
  await prisma.aiTicketSubmission.update({
    where: { id: submissionId },
    data: {
      status: "SUBMITTED",
      ticketId: ticket.id,
      ticketNumber: ticket.number,
      submittedAt: new Date(),
      errorMessage: null,
    },
  });

  if (options?.reconciled) {
    await writeAudit(prisma, {
      actorId: actor.id,
      action: "ai.ticket.submission_reconciled",
      entityType: "ai_ticket_submission",
      entityId: submissionId,
      summary: `AI ticket submission reconciled to ${ticket.number}.`,
      metadata: {
        conversationId,
        idempotencyKey,
        ticketId: ticket.id,
        ticketNumber: ticket.number,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  } else if (!options?.duplicate) {
    await writeAudit(prisma, {
      actorId: actor.id,
      action: "ai.ticket.created",
      entityType: "ticket",
      entityId: ticket.id,
      summary: `AI-assisted ticket ${ticket.number} created.`,
      metadata: {
        conversationId,
        submissionId,
        idempotencyKey,
        ticketNumber: ticket.number,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }

  return {
    duplicate: Boolean(options?.duplicate || options?.reconciled),
    ticketId: ticket.id,
    ticketNumber: ticket.number,
    status: ticket.status,
    title: ticket.title,
  };
}

async function returnSubmitted(
  actor: Actor,
  submission: { id: string; ticketId: string | null; ticketNumber: string | null },
  fallbackTitle: string,
  idempotencyKey: string,
): Promise<ConfirmResult> {
  if (!submission.ticketId || !submission.ticketNumber) {
    throw new AppError("Submission is marked submitted but ticket linkage is missing.");
  }
  const ticket = await prisma.ticket.findUnique({ where: { id: submission.ticketId } });
  await writeAudit(prisma, {
    actorId: actor.id,
    action: "ai.ticket.duplicate_rejected",
    entityType: "ai_ticket_submission",
    entityId: submission.id,
    summary: "Duplicate AI ticket submission returned existing ticket.",
    metadata: {
      ticketId: submission.ticketId,
      ticketNumber: submission.ticketNumber,
      idempotencyKey,
    },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return {
    duplicate: true,
    ticketId: submission.ticketId,
    ticketNumber: submission.ticketNumber,
    status: ticket?.status ?? "NEW",
    title: ticket?.title ?? fallbackTitle,
  };
}

/**
 * If a ticket already exists for this idempotency key, bind the submission and return it.
 * Never creates a second ticket.
 */
async function reconcileExistingTicket(
  actor: Actor,
  submission: { id: string; conversationId: string; status: string },
  idempotencyKey: string,
  _fallbackTitle: string,
): Promise<ConfirmResult | null> {
  const ticket = await findTicketByIdempotencyKey(idempotencyKey);
  if (!ticket) return null;
  if (ticket.requesterId !== actor.id) {
    throw new ForbiddenError("You do not have access to this ticket submission.");
  }
  return finalizeSubmission(actor, submission.id, ticket, idempotencyKey, submission.conversationId, {
    reconciled: submission.status !== "SUBMITTED",
    duplicate: true,
  });
}

/**
 * Prepare an editable ticket draft from an owned conversation.
 * Does not create a Helpdesk ticket.
 */
export async function prepareAiTicketDraft(actor: Actor, input: unknown) {
  assertCanUseAi(actor);
  assertPermission(actor, "tickets.create");
  let conversationId: string;
  try {
    conversationId = prepareAiTicketDraftSchema.parse(input).conversationId;
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError("Choose a conversation."), {
        fieldErrors: zodFieldErrors(error),
      });
    }
    throw error;
  }

  const conversation = await prisma.aiConversation.findUnique({
    where: { id: conversationId },
    include: {
      messages: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!conversation || conversation.status === "ARCHIVED") {
    throw new AppError("Conversation not found.");
  }
  assertOwnsConversation(actor, conversation);

  const completeMessages = conversation.messages.filter((message) => message.status === "COMPLETE");
  if (completeMessages.length < 1) {
    throw new AppError("Add at least one message before preparing a ticket.");
  }

  const knowledgeRefs = [
    ...new Set(
      completeMessages.flatMap((message) => {
        if (!Array.isArray(message.sourceRefs)) return [];
        return message.sourceRefs
          .map((ref) =>
            ref && typeof ref === "object" && "number" in ref
              ? String((ref as { number?: unknown }).number ?? "")
              : "",
          )
          .filter(Boolean);
      }),
    ),
  ];

  const userTexts = completeMessages
    .filter((message) => message.role === "USER")
    .map((message) => message.content);
  const combined = userTexts.join("\n");
  const titleBase = (conversation.title !== "New conversation"
    ? conversation.title
    : userTexts[0] ?? "ICT support request"
  )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  const title = titleBase.length >= 5 ? titleBase : `Support: ${titleBase || "ICT issue"}`.slice(0, 160);

  const categoryId = await suggestCategoryId(combined);
  if (!categoryId) {
    throw new AppError("No active ticket categories are available.");
  }

  const suggestedPriority = await resolvePriority("MEDIUM", "MEDIUM");
  const summary = buildTroubleshootingSummary(completeMessages, knowledgeRefs);
  const description = [
    "Problem reported via AI IT Assistant.",
    "",
    summary,
    "",
    "Please investigate and advise.",
  ]
    .join("\n")
    .slice(0, 8000);

  const draftPayload: DraftPayload = {
    title,
    description,
    categoryId,
    subcategoryId: null,
    impact: "MEDIUM",
    urgency: "MEDIUM",
    affectedEquipment: null,
    assetTag: null,
    incidentLocationId: null,
    contactName: null,
    contactEmail: null,
    contactPhone: null,
    knowledgeRefs,
    suggestedPriority,
  };

  const idempotencyKey = randomUUID();
  const submission = await prisma.aiTicketSubmission.create({
    data: {
      conversationId: conversation.id,
      userId: actor.id,
      idempotencyKey,
      status: "DRAFT",
      draftPayload,
      troubleshootingSummary: summary,
    },
  });

  await writeAudit(prisma, {
    actorId: actor.id,
    action: "ai.ticket.draft_prepared",
    entityType: "ai_ticket_submission",
    entityId: submission.id,
    summary: "AI ticket draft prepared for review.",
    metadata: {
      conversationId: conversation.id,
      idempotencyKey,
      categoryId,
      knowledgeRefs,
    },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });

  const categories = await prisma.ticketCategory.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, code: true, parentId: true },
  });
  const locations = await prisma.location.findMany({
    where: { deletedAt: null, isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true },
    take: 200,
  });

  return {
    submissionId: submission.id,
    idempotencyKey: submission.idempotencyKey,
    conversationId: conversation.id,
    troubleshootingSummary: summary,
    draft: draftPayload,
    categories,
    locations,
    notice:
      "Review and edit the draft. A Helpdesk ticket is created only after you confirm and submit.",
  };
}

/**
 * Confirm and submit through the existing Ticket Service.
 *
 * Guarantees (at-most-one ticket per idempotency key):
 * - Unique `tickets.ai_idempotency_key` prevents a second ticket for the same key.
 * - Submission finalisation is reconciled if the ticket already exists.
 * - Stale SUBMITTING without a ticket may move to FAILED (safe retry) only after verifying no ticket.
 * - Ambiguous fresh SUBMITTING is not auto-retried.
 *
 * Ticket create and submission update are separate DB operations (Ticket Service owns its txn).
 * Recovery uses the unique ticket key rather than claiming a shared transaction.
 */
export async function confirmAiTicketSubmission(actor: Actor, input: unknown) {
  assertCanUseAi(actor);
  assertPermission(actor, "tickets.create");

  const data = parseConfirm(input);

  await writeAudit(prisma, {
    actorId: actor.id,
    action: "ai.ticket.confirmation_received",
    entityType: "ai_ticket_submission",
    entityId: data.submissionId,
    summary: "User confirmed AI ticket submission.",
    metadata: { idempotencyKey: data.idempotencyKey },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });

  const existing = await prisma.aiTicketSubmission.findUnique({
    where: { idempotencyKey: data.idempotencyKey },
    include: { conversation: true },
  });
  if (!existing) {
    throw new AppError("Ticket submission was not found. Prepare a new draft.");
  }
  if (existing.id !== data.submissionId) {
    throw new AppError("Submission identifiers do not match.");
  }
  assertOwnsConversation(actor, existing.conversation);
  if (existing.userId !== actor.id) {
    throw new ForbiddenError("You do not have access to this submission.");
  }

  if (existing.status === "SUBMITTED" && existing.ticketId && existing.ticketNumber) {
    return returnSubmitted(actor, existing, data.title, data.idempotencyKey);
  }

  // Always prefer recovering an already-created ticket for this key.
  const reconciledEarly = await reconcileExistingTicket(
    actor,
    existing,
    data.idempotencyKey,
    data.title,
  );
  if (reconciledEarly) return reconciledEarly;

  if (existing.status === "SUBMITTING") {
    const ageMs = Date.now() - existing.updatedAt.getTime();
    if (ageMs < AI_TICKET_SUBMITTING_STALE_MS) {
      throw new AppError(
        "This submission is already being processed. Wait a moment and try again.",
      );
    }
    // Stale SUBMITTING and no ticket found above → safe to fail for retry.
    await prisma.aiTicketSubmission.update({
      where: { id: existing.id },
      data: {
        status: "FAILED",
        errorMessage:
          "Previous submission attempt timed out before a ticket was recorded. You may retry.",
      },
    });
    await writeAudit(prisma, {
      actorId: actor.id,
      action: "ai.ticket.stale_submitting_failed",
      entityType: "ai_ticket_submission",
      entityId: existing.id,
      summary: "Stale AI ticket SUBMITTING marked FAILED after verifying no ticket exists.",
      metadata: {
        idempotencyKey: data.idempotencyKey,
        ageMs,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }

  // Claim DRAFT/FAILED → SUBMITTING (concurrent second claim gets 0).
  const claim = await prisma.aiTicketSubmission.updateMany({
    where: {
      id: existing.id,
      status: { in: ["DRAFT", "FAILED"] },
      ticketId: null,
    },
    data: {
      status: "SUBMITTING",
      draftPayload: {
        title: data.title,
        description: data.description,
        categoryId: data.categoryId,
        subcategoryId: data.subcategoryId,
        impact: data.impact,
        urgency: data.urgency,
        affectedEquipment: data.affectedEquipment,
        assetTag: data.assetTag,
        incidentLocationId: data.incidentLocationId,
        contactName: data.contactName,
        contactEmail: data.contactEmail,
        contactPhone: data.contactPhone,
      },
      errorMessage: null,
    },
  });

  if (claim.count === 0) {
    const again = await prisma.aiTicketSubmission.findUnique({ where: { id: existing.id } });
    if (again?.status === "SUBMITTED" && again.ticketId && again.ticketNumber) {
      return returnSubmitted(actor, again, data.title, data.idempotencyKey);
    }
    const raced = await reconcileExistingTicket(
      actor,
      existing,
      data.idempotencyKey,
      data.title,
    );
    if (raced) return raced;
    throw new AppError(
      "This submission is already being processed. Wait a moment and refresh.",
    );
  }

  let ticket: Awaited<ReturnType<typeof createTicket>>;
  try {
    const suggestedPriority = await resolvePriority(data.impact, data.urgency);
    ticket = await createTicket(
      actor,
      {
        title: data.title,
        description: data.description,
        categoryId: data.categoryId,
        subcategoryId: data.subcategoryId ?? "",
        impact: data.impact,
        urgency: data.urgency,
        affectedEquipment: data.affectedEquipment ?? "",
        assetTag: data.assetTag ?? "",
        incidentLocationId: data.incidentLocationId ?? "",
        contactName: data.contactName ?? "",
        contactEmail: data.contactEmail ?? "",
        contactPhone: data.contactPhone ?? "",
      },
      {
        source: "AI",
        aiSessionRef: existing.conversationId,
        aiDiagnosticSummary: existing.troubleshootingSummary.slice(0, 4000),
        aiSuggestedCategoryId: data.categoryId,
        aiSuggestedPriority: suggestedPriority,
        aiIdempotencyKey: data.idempotencyKey,
      },
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      const racedTicket = await findTicketByIdempotencyKey(data.idempotencyKey);
      if (racedTicket && racedTicket.requesterId === actor.id) {
        return finalizeSubmission(
          actor,
          existing.id,
          racedTicket,
          data.idempotencyKey,
          existing.conversationId,
          { reconciled: true, duplicate: true },
        );
      }
    }

    const message = error instanceof AppError ? error.message : "Ticket creation failed.";
    // Only mark FAILED when we have verified no ticket exists for this key.
    const orphan = await findTicketByIdempotencyKey(data.idempotencyKey);
    if (orphan) {
      return finalizeSubmission(
        actor,
        existing.id,
        orphan,
        data.idempotencyKey,
        existing.conversationId,
        { reconciled: true, duplicate: true },
      );
    }

    await prisma.aiTicketSubmission.update({
      where: { id: existing.id },
      data: {
        status: "FAILED",
        errorMessage: message.slice(0, 500),
      },
    });
    await writeAudit(prisma, {
      actorId: actor.id,
      action: "ai.ticket.creation_failed",
      entityType: "ai_ticket_submission",
      entityId: existing.id,
      summary: "AI-assisted ticket creation failed.",
      metadata: {
        conversationId: existing.conversationId,
        idempotencyKey: existing.idempotencyKey,
        error: message.slice(0, 200),
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    throw error;
  }

  // Ticket exists — never mark FAILED from here even if finalisation throws.
  try {
    return await finalizeSubmission(
      actor,
      existing.id,
      ticket,
      data.idempotencyKey,
      existing.conversationId,
    );
  } catch (finalizeError) {
    await writeAudit(prisma, {
      actorId: actor.id,
      action: "ai.ticket.finalisation_deferred",
      entityType: "ai_ticket_submission",
      entityId: existing.id,
      summary: `Ticket ${ticket.number} created; submission finalisation will reconcile on retry.`,
      metadata: {
        ticketId: ticket.id,
        ticketNumber: ticket.number,
        idempotencyKey: data.idempotencyKey,
        error:
          finalizeError instanceof Error
            ? finalizeError.message.slice(0, 200)
            : "finalisation_failed",
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    // Return success to the user — ticket is real; retry will reconcile SUBMITTING → SUBMITTED.
    return {
      duplicate: false,
      ticketId: ticket.id,
      ticketNumber: ticket.number,
      status: ticket.status,
      title: ticket.title,
    };
  }
}

export async function listAiTicketSubmissionsForConversation(actor: Actor, conversationId: string) {
  assertCanUseAi(actor);
  const conversation = await prisma.aiConversation.findUnique({ where: { id: conversationId } });
  if (!conversation || conversation.status === "ARCHIVED") {
    throw new AppError("Conversation not found.");
  }
  assertOwnsConversation(actor, conversation);
  return prisma.aiTicketSubmission.findMany({
    where: { conversationId, userId: actor.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      ticketId: true,
      ticketNumber: true,
      idempotencyKey: true,
      createdAt: true,
      submittedAt: true,
    },
  });
}
