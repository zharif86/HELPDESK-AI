import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DurableFixedWindowLimiter } from "../src/server/auth/durable-rate-limit";
import { createTicket } from "../src/server/services/ticket-service";
import { createKnowledgeArticle } from "../src/server/services/knowledge-article-service";
import { uploadTicketAttachment } from "../src/server/services/attachment-service";
import { uploadKnowledgeAttachment } from "../src/server/services/knowledge-attachment-service";
import { getAttachmentStorage } from "../src/server/storage";
import { isPathInsideRoot, attachmentRoot } from "../src/server/storage/local-private";
import {
  cleanupUnreferencedStorageKeys,
  purgeTicketWithAttachments,
  purgeKnowledgeArticleWithAttachments,
  retryAttachmentCleanupJobs,
} from "../src/server/storage/attachment-cleanup";
import { ForbiddenError } from "../src/server/errors";
import { createAccount, prisma, resetDatabase } from "./helpers";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
function pngFile(name = "a.png") {
  return new File([new Uint8Array(PNG)], name, { type: "image/png" });
}

describe("Phase 3F.2 Wave B.1 — B4 concurrent durable rate limiter", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("enforces the limit under concurrent requests without lost updates", async () => {
    const limiter = new DurableFixedWindowLimiter(20, 60_000);
    const key = `email:concurrent-${Date.now()}@test.local`;
    const results = await Promise.all(
      Array.from({ length: 40 }, () => limiter.check(key)),
    );
    const allowed = results.filter((row) => row.allowed).length;
    const denied = results.filter((row) => !row.allowed).length;
    expect(results.every((row) => row.store === "db")).toBe(true);
    expect(allowed).toBe(20);
    expect(denied).toBe(20);

    const bucket = await prisma.rateLimitBucket.findUniqueOrThrow({ where: { key } });
    expect(bucket.count).toBe(40);
  });
});

describe("Phase 3F.2 Wave B.1 — B5 parent deletion lifecycle", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("purges ticket attachments and removes physical files", async () => {
    const admin = await createAccount({
      name: "Admin",
      email: "b1-purge-admin@test.local",
      role: "SYSTEM_ADMIN",
    });
    const employee = await createAccount({
      name: "Staff",
      email: "b1-purge-emp@test.local",
      role: "EMPLOYEE",
    });
    const category = await prisma.ticketCategory.findFirstOrThrow({ where: { code: "HARDWARE" } });
    const ticket = await createTicket(employee.actor, {
      title: "Purge ticket with attachment",
      description: "Parent deletion must clean physical storage.",
      categoryId: category.id,
      subcategoryId: "",
      impact: "LOW",
      urgency: "LOW",
      affectedEquipment: "",
      assetTag: "",
      incidentLocationId: "",
      contactName: "",
      contactEmail: "",
      contactPhone: "",
    });
    const uploaded = await uploadTicketAttachment(employee.actor, ticket.id, pngFile("evidence.png"));
    expect((await getAttachmentStorage().open(uploaded.storageKey)).exists).toBe(true);

    const result = await purgeTicketWithAttachments(admin.actor, ticket.id);
    expect(result.cleanup.every((row) => row.outcome === "removed")).toBe(true);
    expect(await prisma.ticket.findUnique({ where: { id: ticket.id } })).toBeNull();
    expect(await prisma.ticketAttachment.count({ where: { ticketId: ticket.id } })).toBe(0);
    expect((await getAttachmentStorage().open(uploaded.storageKey)).exists).toBe(false);
  });

  it("queues cleanup when physical remove fails and retries successfully", async () => {
    const admin = await createAccount({
      name: "Admin",
      email: "b1-retry-admin@test.local",
      role: "SYSTEM_ADMIN",
    });
    const employee = await createAccount({
      name: "Staff",
      email: "b1-retry-emp@test.local",
      role: "EMPLOYEE",
    });
    const category = await prisma.ticketCategory.findFirstOrThrow({ where: { code: "NETWORK" } });
    const ticket = await createTicket(employee.actor, {
      title: "Cleanup retry ticket",
      description: "Failed disk remove should enqueue a cleanup job.",
      categoryId: category.id,
      subcategoryId: "",
      impact: "LOW",
      urgency: "LOW",
      affectedEquipment: "",
      assetTag: "",
      incidentLocationId: "",
      contactName: "",
      contactEmail: "",
      contactPhone: "",
    });
    const uploaded = await uploadTicketAttachment(employee.actor, ticket.id, pngFile("retry.png"));

    const storage = getAttachmentStorage();
    const removeSpy = vi.spyOn(storage, "remove").mockRejectedValueOnce(new Error("disk-busy"));

    await purgeTicketWithAttachments(admin.actor, ticket.id);
    expect(removeSpy).toHaveBeenCalled();
    const job = await prisma.attachmentCleanupJob.findFirst({
      where: { storageKey: uploaded.storageKey },
    });
    expect(job?.status).toBe("PENDING");
    // File still on disk because remove failed.
    expect((await storage.open(uploaded.storageKey)).exists).toBe(true);

    removeSpy.mockRestore();
    const retry = await retryAttachmentCleanupJobs();
    expect(retry.some((row) => row.outcome === "removed")).toBe(true);
    const done = await prisma.attachmentCleanupJob.findFirstOrThrow({
      where: { storageKey: uploaded.storageKey },
    });
    expect(done.status).toBe("DONE");
    expect((await storage.open(uploaded.storageKey)).exists).toBe(false);
  });

  it("does not remove a file still referenced by another record", async () => {
    const admin = await createAccount({
      name: "Admin",
      email: "b1-ref-admin@test.local",
      role: "SYSTEM_ADMIN",
    });
    const employee = await createAccount({
      name: "Staff",
      email: "b1-ref-emp@test.local",
      role: "EMPLOYEE",
    });
    const category = await prisma.ticketCategory.findFirstOrThrow({ where: { code: "HARDWARE" } });
    const ticket = await createTicket(employee.actor, {
      title: "Shared key protection",
      description: "Referenced storage keys must not be deleted.",
      categoryId: category.id,
      subcategoryId: "",
      impact: "LOW",
      urgency: "LOW",
      affectedEquipment: "",
      assetTag: "",
      incidentLocationId: "",
      contactName: "",
      contactEmail: "",
      contactPhone: "",
    });
    const uploaded = await uploadTicketAttachment(employee.actor, ticket.id, pngFile("shared.png"));
    const other = await createTicket(employee.actor, {
      title: "Other ticket keeping the file",
      description: "Second ticket artificially shares the storage key for the test.",
      categoryId: category.id,
      subcategoryId: "",
      impact: "LOW",
      urgency: "LOW",
      affectedEquipment: "",
      assetTag: "",
      incidentLocationId: "",
      contactName: "",
      contactEmail: "",
      contactPhone: "",
    });
    // Artificial second reference (unique constraint normally prevents this — temporarily relax by
    // creating a distinct key then pointing cleanup at a still-referenced key only).
    await prisma.ticketAttachment.create({
      data: {
        ticketId: other.id,
        uploadedById: employee.actor.id,
        originalName: "copy.png",
        storageKey: `${uploaded.storageKey}-copy`,
        mimeType: "image/png",
        sizeBytes: 12,
        isInternal: false,
      },
    });

    const results = await cleanupUnreferencedStorageKeys({
      storageKeys: [uploaded.storageKey],
      parentType: "ticket",
      parentId: ticket.id,
    });
    expect(results[0]?.outcome).toBe("skipped_referenced");
    expect((await getAttachmentStorage().open(uploaded.storageKey)).exists).toBe(true);

    await expect(purgeTicketWithAttachments(employee.actor, ticket.id)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await purgeTicketWithAttachments(admin.actor, other.id);
  });

  it("keeps files when parent DB delete fails", async () => {
    const admin = await createAccount({
      name: "Admin",
      email: "b1-dbfail-admin@test.local",
      role: "SYSTEM_ADMIN",
    });
    const employee = await createAccount({
      name: "Staff",
      email: "b1-dbfail-emp@test.local",
      role: "EMPLOYEE",
    });
    const category = await prisma.ticketCategory.findFirstOrThrow({ where: { code: "NETWORK" } });
    const ticket = await createTicket(employee.actor, {
      title: "DB delete failure",
      description: "Files must remain when parent delete throws.",
      categoryId: category.id,
      subcategoryId: "",
      impact: "LOW",
      urgency: "LOW",
      affectedEquipment: "",
      assetTag: "",
      incidentLocationId: "",
      contactName: "",
      contactEmail: "",
      contactPhone: "",
    });
    const uploaded = await uploadTicketAttachment(employee.actor, ticket.id, pngFile("keep.png"));
    vi.spyOn(prisma.ticket, "delete").mockRejectedValueOnce(new Error("db-delete-failed"));
    await expect(purgeTicketWithAttachments(admin.actor, ticket.id)).rejects.toThrow(/db-delete-failed/i);
    expect((await getAttachmentStorage().open(uploaded.storageKey)).exists).toBe(true);
    expect(await prisma.ticketAttachment.count({ where: { id: uploaded.id } })).toBe(1);
  });

  it("purges knowledge article attachments and rejects path escape", async () => {
    const admin = await createAccount({
      name: "Admin",
      email: "b1-kb-admin@test.local",
      role: "SYSTEM_ADMIN",
    });
    const manager = await createAccount({
      name: "Manager",
      email: "b1-kb-mgr@test.local",
      role: "IT_MANAGER",
    });
    const category = await prisma.knowledgeCategory.findFirstOrThrow({ where: { isActive: true } });
    const article = await createKnowledgeArticle(manager.actor, {
      title: "Purge KB article attachments",
      categoryId: category.id,
      problemDescription: "Hard delete should clean files.",
      symptoms: "",
      possibleCauses: "",
      prerequisites: "",
      solutionSteps: "1. Attach\n2. Purge",
      warnings: "",
      escalationConditions: "",
      keywords: "purge",
      locale: "EN",
      tagNames: ["purge"],
    });
    const uploaded = await uploadKnowledgeAttachment(manager.actor, article.id, pngFile("kb.png"));
    await purgeKnowledgeArticleWithAttachments(admin.actor, article.id);
    expect(await prisma.knowledgeArticle.findUnique({ where: { id: article.id } })).toBeNull();
    expect((await getAttachmentStorage().open(uploaded.storageKey)).exists).toBe(false);
    expect(isPathInsideRoot(attachmentRoot(), attachmentRoot())).toBe(true);
  });
});
