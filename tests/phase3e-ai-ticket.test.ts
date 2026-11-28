import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError, AppError } from "../src/server/errors";
import { updateAiConfiguration } from "../src/server/services/ai-configuration-service";
import {
  createAiConversation,
  sendAiConversationMessage,
} from "../src/server/services/ai-conversation-service";
import {
  AI_TICKET_SUBMITTING_STALE_MS,
  confirmAiTicketSubmission,
  prepareAiTicketDraft,
} from "../src/server/services/ai-ticket-service";
import { createAccount, prisma, resetDatabase } from "./helpers";

type ConfirmPayload = {
  submissionId: string;
  idempotencyKey: string;
  title: string;
  description: string;
  categoryId: string;
  subcategoryId: string;
  impact: "HIGH" | "MEDIUM" | "LOW";
  urgency: "HIGH" | "MEDIUM" | "LOW";
  affectedEquipment: string;
  assetTag: string;
  incidentLocationId: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  confirm: "yes";
};

function confirmPayload(
  draft: Awaited<ReturnType<typeof prepareAiTicketDraft>>,
  overrides: Partial<ConfirmPayload> = {},
): ConfirmPayload {
  return {
    submissionId: draft.submissionId,
    idempotencyKey: draft.idempotencyKey,
    title: draft.draft.title,
    description: draft.draft.description,
    categoryId: draft.draft.categoryId,
    subcategoryId: "",
    impact: "MEDIUM",
    urgency: "MEDIUM",
    affectedEquipment: "",
    assetTag: "",
    incidentLocationId: "",
    contactName: "",
    contactEmail: "",
    contactPhone: "",
    confirm: "yes",
    ...overrides,
  };
}

async function enableMockAi(admin: Awaited<ReturnType<typeof createAccount>>["actor"]) {
  await updateAiConfiguration(admin, {
    enabled: true,
    chatProviderKey: "mock",
    chatModel: "mock-chat-v1",
    embeddingProviderKey: "mock",
    embeddingModel: "mock-embed-v1",
    embeddingDimensions: 32,
    embeddingVersion: "v1",
    maxRequestsPerUserPerHour: 200,
    requestTimeoutMs: 10_000,
    minRetrievalScore: 0.01,
  });
}

async function conversationWithMessage(
  actor: Awaited<ReturnType<typeof createAccount>>["actor"],
) {
  const conversation = await createAiConversation(actor, {});
  await sendAiConversationMessage(actor, conversation.id, {
    content: "Laptop cannot connect to office Wi-Fi after password change.",
  });
  return conversation;
}

describe("Phase 3E AI-to-Ticket", () => {
  beforeEach(async () => {
    await resetDatabase();
    delete process.env.AI_ALLOW_EXTERNAL_PROVIDERS;
  });

  it("prepares a draft from conversation without creating a ticket", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "admin-3e@test.local",
      role: "SYSTEM_ADMIN",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-3e@test.local",
      role: "EMPLOYEE",
    });
    await enableMockAi(admin);
    const conversation = await conversationWithMessage(employee);

    const draft = await prepareAiTicketDraft(employee, { conversationId: conversation.id });
    expect(draft.submissionId).toBeTruthy();
    expect(draft.idempotencyKey.length).toBeGreaterThanOrEqual(16);
    expect(draft.draft.title.length).toBeGreaterThanOrEqual(5);
    expect(draft.draft.categoryId).toBeTruthy();
    expect(draft.draft.impact).toBe("MEDIUM");
    expect(await prisma.ticket.count()).toBe(0);

    const audits = await prisma.auditLog.findMany({
      where: { action: "ai.ticket.draft_prepared" },
    });
    expect(audits.length).toBe(1);
  });

  it("requires explicit confirmation and uses Ticket Service with AI source", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "admin-3e-confirm@test.local",
      role: "SYSTEM_ADMIN",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-3e-confirm@test.local",
      role: "EMPLOYEE",
    });
    await enableMockAi(admin);
    const conversation = await conversationWithMessage(employee);
    const draft = await prepareAiTicketDraft(employee, { conversationId: conversation.id });

    await expect(
      confirmAiTicketSubmission(employee, {
        ...draft.draft,
        submissionId: draft.submissionId,
        idempotencyKey: draft.idempotencyKey,
        contactEmail: "",
        confirm: "no",
      }),
    ).rejects.toBeInstanceOf(AppError);

    const created = await confirmAiTicketSubmission(employee, {
      submissionId: draft.submissionId,
      idempotencyKey: draft.idempotencyKey,
      title: draft.draft.title,
      description: draft.draft.description,
      categoryId: draft.draft.categoryId,
      subcategoryId: "",
      impact: "MEDIUM",
      urgency: "HIGH",
      affectedEquipment: "Laptop",
      assetTag: "",
      incidentLocationId: "",
      contactName: "",
      contactEmail: "",
      contactPhone: "",
      confirm: "yes",
    });

    expect(created.duplicate).toBe(false);
    expect(created.ticketNumber).toMatch(/^INC-\d{4}-\d{6}$/);

    const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: created.ticketId } });
    expect(ticket.source).toBe("AI");
    expect(ticket.requesterId).toBe(employee.id);
    expect(ticket.aiSessionRef).toBe(conversation.id);
    expect(ticket.aiDiagnosticSummary).toBeTruthy();
    expect(ticket.status).toBe("NEW");

    const successAudit = await prisma.auditLog.findFirst({
      where: { action: "ai.ticket.created", entityId: ticket.id },
    });
    expect(successAudit).toBeTruthy();
  });

  it("is idempotent for repeated submissions with the same key", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "admin-3e-idem@test.local",
      role: "SYSTEM_ADMIN",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-3e-idem@test.local",
      role: "EMPLOYEE",
    });
    await enableMockAi(admin);
    const conversation = await conversationWithMessage(employee);
    const draft = await prepareAiTicketDraft(employee, { conversationId: conversation.id });
    const payload = {
      submissionId: draft.submissionId,
      idempotencyKey: draft.idempotencyKey,
      title: "Wi-Fi still failing after steps",
      description: draft.draft.description,
      categoryId: draft.draft.categoryId,
      subcategoryId: "",
      impact: "MEDIUM" as const,
      urgency: "MEDIUM" as const,
      affectedEquipment: "",
      assetTag: "",
      incidentLocationId: "",
      contactName: "",
      contactEmail: "",
      contactPhone: "",
      confirm: "yes" as const,
    };

    const first = await confirmAiTicketSubmission(employee, payload);
    const second = await confirmAiTicketSubmission(employee, payload);
    expect(second.duplicate).toBe(true);
    expect(second.ticketId).toBe(first.ticketId);
    expect(await prisma.ticket.count()).toBe(1);

    const duplicateAudit = await prisma.auditLog.findFirst({
      where: { action: "ai.ticket.duplicate_rejected" },
    });
    expect(duplicateAudit).toBeTruthy();
  });

  it("denies cross-user draft and submit", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "admin-3e-x@test.local",
      role: "SYSTEM_ADMIN",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-3e-x@test.local",
      role: "EMPLOYEE",
    });
    const { actor: other } = await createAccount({
      name: "Other",
      email: "other-3e-x@test.local",
      role: "EMPLOYEE",
    });
    await enableMockAi(admin);
    const conversation = await conversationWithMessage(employee);
    const draft = await prepareAiTicketDraft(employee, { conversationId: conversation.id });

    await expect(
      prepareAiTicketDraft(other, { conversationId: conversation.id }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      confirmAiTicketSubmission(other, {
        submissionId: draft.submissionId,
        idempotencyKey: draft.idempotencyKey,
        title: draft.draft.title,
        description: draft.draft.description,
        categoryId: draft.draft.categoryId,
        subcategoryId: "",
        impact: "LOW",
        urgency: "LOW",
        affectedEquipment: "",
        assetTag: "",
        incidentLocationId: "",
        contactName: "",
        contactEmail: "",
        contactPhone: "",
        confirm: "yes",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("records failure without creating a ticket when category is invalid", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "admin-3e-fail@test.local",
      role: "SYSTEM_ADMIN",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-3e-fail@test.local",
      role: "EMPLOYEE",
    });
    await enableMockAi(admin);
    const conversation = await conversationWithMessage(employee);
    const draft = await prepareAiTicketDraft(employee, { conversationId: conversation.id });

    await expect(
      confirmAiTicketSubmission(employee, {
        submissionId: draft.submissionId,
        idempotencyKey: draft.idempotencyKey,
        title: "Valid title here",
        description: draft.draft.description,
        categoryId: "nonexistent-category-id",
        subcategoryId: "",
        impact: "MEDIUM",
        urgency: "MEDIUM",
        affectedEquipment: "",
        assetTag: "",
        incidentLocationId: "",
        contactName: "",
        contactEmail: "",
        contactPhone: "",
        confirm: "yes",
      }),
    ).rejects.toBeInstanceOf(AppError);

    expect(await prisma.ticket.count()).toBe(0);
    const submission = await prisma.aiTicketSubmission.findUniqueOrThrow({
      where: { id: draft.submissionId },
    });
    expect(submission.status).toBe("FAILED");
    const failAudit = await prisma.auditLog.findFirst({
      where: { action: "ai.ticket.creation_failed" },
    });
    expect(failAudit).toBeTruthy();
  });

  describe("idempotency failure scenarios", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    async function seededDraft() {
      const { actor: admin } = await createAccount({
        name: "Admin",
        email: `admin-3e-idem-${randomUUID()}@test.local`,
        role: "SYSTEM_ADMIN",
      });
      const { actor: employee } = await createAccount({
        name: "Employee",
        email: `emp-3e-idem-${randomUUID()}@test.local`,
        role: "EMPLOYEE",
      });
      await enableMockAi(admin);
      const conversation = await conversationWithMessage(employee);
      const draft = await prepareAiTicketDraft(employee, { conversationId: conversation.id });
      return { employee, draft, payload: confirmPayload(draft) };
    }

    it("1. creates a ticket and marks submission SUBMITTED on success", async () => {
      const { employee, draft, payload } = await seededDraft();
      const created = await confirmAiTicketSubmission(employee, payload);

      expect(created.duplicate).toBe(false);
      expect(await prisma.ticket.count()).toBe(1);

      const submission = await prisma.aiTicketSubmission.findUniqueOrThrow({
        where: { id: draft.submissionId },
      });
      expect(submission.status).toBe("SUBMITTED");
      expect(submission.ticketId).toBe(created.ticketId);

      const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: created.ticketId } });
      expect(ticket.aiIdempotencyKey).toBe(draft.idempotencyKey);
    });

    it("2. recovers when ticket exists but submission finalisation failed", async () => {
      const { employee, draft, payload } = await seededDraft();

      const originalUpdate = prisma.aiTicketSubmission.update.bind(prisma.aiTicketSubmission);
      vi.spyOn(prisma.aiTicketSubmission, "update").mockImplementation(((args: {
        data?: { status?: string };
      }) => {
        if (args.data?.status === "SUBMITTED") {
          return Promise.reject(new Error("simulated finalisation failure"));
        }
        return originalUpdate(args as Parameters<typeof originalUpdate>[0]);
      }) as unknown as typeof prisma.aiTicketSubmission.update);

      const created = await confirmAiTicketSubmission(employee, payload);
      expect(created.ticketId).toBeTruthy();
      expect(await prisma.ticket.count()).toBe(1);

      const mid = await prisma.aiTicketSubmission.findUniqueOrThrow({
        where: { id: draft.submissionId },
      });
      expect(mid.status).toBe("SUBMITTING");
      expect(mid.ticketId).toBeNull();

      const deferred = await prisma.auditLog.findFirst({
        where: { action: "ai.ticket.finalisation_deferred" },
      });
      expect(deferred).toBeTruthy();

      vi.restoreAllMocks();

      const retry = await confirmAiTicketSubmission(employee, payload);
      expect(retry.ticketId).toBe(created.ticketId);
      expect(await prisma.ticket.count()).toBe(1);

      const submission = await prisma.aiTicketSubmission.findUniqueOrThrow({
        where: { id: draft.submissionId },
      });
      expect(submission.status).toBe("SUBMITTED");
      expect(submission.ticketId).toBe(created.ticketId);

      const reconciled = await prisma.auditLog.findFirst({
        where: { action: "ai.ticket.submission_reconciled" },
      });
      expect(reconciled).toBeTruthy();
    });

    it("3. reconciles after crash between ticket create and submission update", async () => {
      const { employee, draft, payload } = await seededDraft();
      const first = await confirmAiTicketSubmission(employee, payload);

      await prisma.aiTicketSubmission.update({
        where: { id: draft.submissionId },
        data: {
          status: "SUBMITTING",
          ticketId: null,
          ticketNumber: null,
          submittedAt: null,
        },
      });

      const retry = await confirmAiTicketSubmission(employee, payload);
      expect(retry.ticketId).toBe(first.ticketId);
      expect(await prisma.ticket.count()).toBe(1);

      const submission = await prisma.aiTicketSubmission.findUniqueOrThrow({
        where: { id: draft.submissionId },
      });
      expect(submission.status).toBe("SUBMITTED");
    });

    it("4. concurrent confirmations with the same key create only one ticket", async () => {
      const { employee, payload } = await seededDraft();

      const results = await Promise.allSettled([
        confirmAiTicketSubmission(employee, payload),
        confirmAiTicketSubmission(employee, payload),
      ]);

      expect(await prisma.ticket.count()).toBe(1);

      const fulfilled = results.filter((result) => result.status === "fulfilled");
      expect(fulfilled.length).toBeGreaterThanOrEqual(1);
      const ticketIds = new Set(
        fulfilled.map((result) => (result as PromiseFulfilledResult<{ ticketId: string }>).value.ticketId),
      );
      expect(ticketIds.size).toBe(1);

      for (const result of results) {
        if (result.status === "rejected") {
          expect(result.reason).toBeInstanceOf(AppError);
        }
      }
    });

    it("5. retry after simulated network timeout returns the same ticket", async () => {
      const { employee, payload } = await seededDraft();
      const first = await confirmAiTicketSubmission(employee, payload);
      // Client timed out; user retries with the same idempotency key.
      const retry = await confirmAiTicketSubmission(employee, payload);

      expect(retry.duplicate).toBe(true);
      expect(retry.ticketId).toBe(first.ticketId);
      expect(retry.ticketNumber).toBe(first.ticketNumber);
      expect(await prisma.ticket.count()).toBe(1);
    });

    it("6. fresh SUBMITTING is not auto-retried; stale SUBMITTING without ticket becomes FAILED", async () => {
      const { employee, draft, payload } = await seededDraft();

      await prisma.aiTicketSubmission.update({
        where: { id: draft.submissionId },
        data: { status: "SUBMITTING", updatedAt: new Date() },
      });

      await expect(confirmAiTicketSubmission(employee, payload)).rejects.toBeInstanceOf(AppError);
      expect(await prisma.ticket.count()).toBe(0);
      const stillSubmitting = await prisma.aiTicketSubmission.findUniqueOrThrow({
        where: { id: draft.submissionId },
      });
      expect(stillSubmitting.status).toBe("SUBMITTING");

      const staleAt = new Date(Date.now() - AI_TICKET_SUBMITTING_STALE_MS - 1_000);
      await prisma.$executeRaw`
        UPDATE "ai_ticket_submissions"
        SET "status" = 'SUBMITTING', "updated_at" = ${staleAt}
        WHERE "id" = ${draft.submissionId}
      `;

      const created = await confirmAiTicketSubmission(employee, payload);
      expect(created.duplicate).toBe(false);
      expect(await prisma.ticket.count()).toBe(1);

      const staleAudit = await prisma.auditLog.findFirst({
        where: { action: "ai.ticket.stale_submitting_failed" },
      });
      expect(staleAudit).toBeTruthy();
    });

    it("7. FAILED submission can be retried and creates exactly one ticket", async () => {
      const { employee, draft, payload } = await seededDraft();

      await expect(
        confirmAiTicketSubmission(
          employee,
          confirmPayload(draft, { categoryId: "nonexistent-category-id" }),
        ),
      ).rejects.toBeInstanceOf(AppError);

      const failed = await prisma.aiTicketSubmission.findUniqueOrThrow({
        where: { id: draft.submissionId },
      });
      expect(failed.status).toBe("FAILED");
      expect(await prisma.ticket.count()).toBe(0);

      const created = await confirmAiTicketSubmission(employee, payload);
      expect(created.duplicate).toBe(false);
      expect(await prisma.ticket.count()).toBe(1);

      const submission = await prisma.aiTicketSubmission.findUniqueOrThrow({
        where: { id: draft.submissionId },
      });
      expect(submission.status).toBe("SUBMITTED");
    });

    it("8. previously submitted key returns the existing ticket without creating another", async () => {
      const { employee, payload } = await seededDraft();
      const first = await confirmAiTicketSubmission(employee, payload);
      const again = await confirmAiTicketSubmission(employee, payload);

      expect(again.duplicate).toBe(true);
      expect(again.ticketId).toBe(first.ticketId);
      expect(await prisma.ticket.count()).toBe(1);
    });
  });
});
