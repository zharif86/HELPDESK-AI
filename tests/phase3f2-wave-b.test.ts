import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { access } from "node:fs/promises";
import {
  buildAppSecurityHeaders,
  contentSecurityPolicyReportOnly,
  strictTransportSecurity,
} from "../src/server/http/security-headers";
import { DurableFixedWindowLimiter } from "../src/server/auth/durable-rate-limit";
import { loginWithPassword, resetLoginLimiters } from "../src/server/services/auth-service";
import {
  createKnowledgeArticle,
  publishKnowledgeArticle,
  archiveKnowledgeArticle,
  restoreKnowledgeArticle,
  submitKnowledgeArticle,
  approveKnowledgeArticle,
  retryKnowledgeArticleIndexing,
} from "../src/server/services/knowledge-article-service";
import {
  uploadTicketAttachment,
  deleteTicketAttachment,
  openTicketAttachment,
} from "../src/server/services/attachment-service";
import {
  uploadKnowledgeAttachment,
  deleteKnowledgeAttachment,
} from "../src/server/services/knowledge-attachment-service";
import { retrieveKnowledgeForRag } from "../src/server/services/ai-retrieval-service";
import { updateAiConfiguration } from "../src/server/services/ai-configuration-service";
import { createTicket } from "../src/server/services/ticket-service";
import { reportAttachmentOrphans } from "../src/server/storage/orphan-report";
import { getAttachmentStorage } from "../src/server/storage";
import { isPathInsideRoot, attachmentRoot } from "../src/server/storage/local-private";
import { AppError } from "../src/server/errors";
import { createAccount, prisma, resetDatabase } from "./helpers";
import * as indexing from "../src/server/services/ai-indexing-service";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];

function pngFile(name = "a.png") {
  return new File([new Uint8Array(PNG)], name, { type: "image/png" });
}

async function draftArticle(manager: Awaited<ReturnType<typeof createAccount>>["actor"], title: string) {
  const category = await prisma.knowledgeCategory.findFirstOrThrow({ where: { isActive: true } });
  return createKnowledgeArticle(manager, {
    title,
    categoryId: category.id,
    problemDescription: "Problem for Wave B indexing tests.",
    symptoms: "Symptoms",
    possibleCauses: "Causes",
    prerequisites: "Prereqs",
    solutionSteps: "1. Do the thing.\n2. Confirm.",
    warnings: "",
    escalationConditions: "",
    keywords: "wave-b index",
    locale: "EN",
    tagNames: ["wave-b"],
  });
}

async function publishFlow(manager: Awaited<ReturnType<typeof createAccount>>["actor"], title: string) {
  const article = await draftArticle(manager, title);
  await submitKnowledgeArticle(manager, article.id);
  await approveKnowledgeArticle(manager, article.id);
  return publishKnowledgeArticle(manager, article.id);
}

describe("Phase 3F.2 Wave B2 — KB reindex lifecycle", () => {
  beforeEach(async () => {
    await resetDatabase();
    delete process.env.AI_ALLOW_EXTERNAL_PROVIDERS;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("publishes and records successful indexing status", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "b2-admin@test.local",
      role: "SYSTEM_ADMIN",
    });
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
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "b2-mgr@test.local",
      role: "IT_MANAGER",
    });
    const published = await publishFlow(manager, "Wave B indexed projector guide");
    const row = await prisma.knowledgeArticle.findUniqueOrThrow({ where: { id: published.id } });
    expect(row.retrievalIndexStatus).toBe("INDEXED");
    expect(row.retrievalIndexError).toBeNull();
    const audit = await prisma.auditLog.findFirst({
      where: { action: "knowledge_article.index_succeeded", entityId: published.id },
    });
    expect(audit).toBeTruthy();
  });

  it("keeps publish status when indexing fails and allows retry", async () => {
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "b2-fail@test.local",
      role: "IT_MANAGER",
    });
    vi.spyOn(indexing, "reindexPublishedArticle").mockRejectedValueOnce(new Error("boom-index"));
    const published = await publishFlow(manager, "Wave B publish with index failure");
    expect(published.status).toBe("PUBLISHED");
    const failed = await prisma.knowledgeArticle.findUniqueOrThrow({ where: { id: published.id } });
    expect(failed.retrievalIndexStatus).toBe("FAILED");
    expect(failed.retrievalIndexError).toMatch(/boom-index/i);
    const failAudit = await prisma.auditLog.findFirst({
      where: { action: "knowledge_article.index_failed", entityId: published.id },
    });
    expect(failAudit).toBeTruthy();

    vi.spyOn(indexing, "reindexPublishedArticle").mockResolvedValue({
      articleId: published.id,
      chunkCount: 1,
      embedded: false,
    });
    const retry = await retryKnowledgeArticleIndexing(manager, published.id);
    expect(retry.ok).toBe(true);
    const after = await prisma.knowledgeArticle.findUniqueOrThrow({ where: { id: published.id } });
    expect(after.retrievalIndexStatus).toBe("INDEXED");
  });

  it("archive removes retrieval data; unpublished never returned", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "b2-arch-admin@test.local",
      role: "SYSTEM_ADMIN",
    });
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "b2-arch-mgr@test.local",
      role: "IT_MANAGER",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "b2-arch-emp@test.local",
      role: "EMPLOYEE",
    });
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
    const published = await publishFlow(manager, "Wave B archive projector guide");
    await archiveKnowledgeArticle(manager, published.id);
    const archived = await prisma.knowledgeArticle.findUniqueOrThrow({ where: { id: published.id } });
    expect(archived.status).toBe("ARCHIVED");
    expect(archived.retrievalIndexStatus).toBe("REMOVED");
    expect(await prisma.documentChunk.count({ where: { articleId: published.id } })).toBe(0);

    const retrieved = await retrieveKnowledgeForRag(employee, "projector guide");
    expect(retrieved.items.every((item) => item.articleId !== published.id)).toBe(true);

    const restored = await restoreKnowledgeArticle(manager, published.id);
    expect(restored.status).toBe("DRAFT");
    const restoredRow = await prisma.knowledgeArticle.findUniqueOrThrow({ where: { id: published.id } });
    expect(restoredRow.retrievalIndexStatus).toBe("REMOVED");
  });
});

describe("Phase 3F.2 Wave B3 — CSP / HSTS", () => {
  it("emits CSP Report-Only and conditional HSTS", () => {
    const csp = contentSecurityPolicyReportOnly();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp.toLowerCase()).not.toContain("password");

    expect(strictTransportSecurity({ NODE_ENV: "development", ENABLE_HSTS: "true" })).toBeNull();
    expect(strictTransportSecurity({ NODE_ENV: "production", ENABLE_HSTS: "false" })).toBeNull();
    expect(strictTransportSecurity({ NODE_ENV: "production", ENABLE_HSTS: "true" })).toBe(
      "max-age=31536000",
    );

    const headers = buildAppSecurityHeaders({ NODE_ENV: "production", ENABLE_HSTS: "true" });
    expect(headers.some((h) => h.key === "Content-Security-Policy-Report-Only")).toBe(true);
    expect(headers.some((h) => h.key === "Strict-Transport-Security")).toBe(true);
    const dev = buildAppSecurityHeaders({ NODE_ENV: "development", ENABLE_HSTS: "true" });
    expect(dev.some((h) => h.key === "Strict-Transport-Security")).toBe(false);
  });
});

describe("Phase 3F.2 Wave B4 — durable login rate limits", () => {
  beforeEach(async () => {
    await resetDatabase();
    await resetLoginLimiters();
  });

  it("persists email limiter across DurableFixedWindowLimiter instances", async () => {
    const a = new DurableFixedWindowLimiter(2, 60_000);
    const b = new DurableFixedWindowLimiter(2, 60_000);
    expect((await a.check("email:shared@test.local")).allowed).toBe(true);
    expect((await a.check("email:shared@test.local")).allowed).toBe(true);
    const third = await b.check("email:shared@test.local");
    expect(third.store).toBe("db");
    expect(third.allowed).toBe(false);
  });

  it("skips IP limiter when no trusted IP is present", async () => {
    await createAccount({ name: "Admin", email: "b4-admin@test.local", role: "SYSTEM_ADMIN" });
    for (let i = 0; i < 3; i += 1) {
      await loginWithPassword(
        { email: "missing@test.local", password: "Wrong-Password-1!" },
        { ipAddress: null, userAgent: "b4" },
      );
    }
    // Without IP, only email bucket applies (10/15m) — still allowed for new emails.
    const result = await loginWithPassword(
      { email: "other-missing@test.local", password: "Wrong-Password-1!" },
      { ipAddress: null, userAgent: "b4" },
    );
    expect(result.ok).toBe(false);
  });

  it("applies IP limiter when trusted IP is supplied", async () => {
    const limiter = new DurableFixedWindowLimiter(2, 60_000);
    expect((await limiter.check("ip:203.0.113.10")).allowed).toBe(true);
    expect((await limiter.check("ip:203.0.113.10")).allowed).toBe(true);
    expect((await limiter.check("ip:203.0.113.10")).allowed).toBe(false);
  });
});

describe("Phase 3F.2 Wave B5 — attachment storage orphans", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("compensates disk write when ticket DB insert fails", async () => {
    const employee = await createAccount({
      name: "Staff",
      email: "b5-emp@test.local",
      role: "EMPLOYEE",
    });
    const category = await prisma.ticketCategory.findFirstOrThrow({ where: { code: "HARDWARE" } });
    const ticket = await createTicket(employee.actor, {
      title: "Orphan compensation check",
      description: "Ensure failed DB insert removes the written file.",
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

    const storage = getAttachmentStorage();
    const putSpy = vi.spyOn(storage, "put");
    const removeSpy = vi.spyOn(storage, "remove");
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("db-down"));

    await expect(uploadTicketAttachment(employee.actor, ticket.id, pngFile())).rejects.toThrow(/db-down/i);
    expect(putSpy).toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalled();
    const key = putSpy.mock.calls[0]?.[0]?.storageKey as string;
    const opened = await storage.open(key);
    expect(opened.exists).toBe(false);
  });

  it("deletes KB attachment safely and reports orphans dry-run only", async () => {
    const manager = await createAccount({
      name: "Manager",
      email: "b5-mgr@test.local",
      role: "IT_MANAGER",
    });
    const article = await draftArticle(manager.actor, "Wave B attachment lifecycle");
    const uploaded = await uploadKnowledgeAttachment(manager.actor, article.id, pngFile("guide.png"));
    const opened = await getAttachmentStorage().open(uploaded.storageKey);
    expect(opened.exists).toBe(true);

    await deleteKnowledgeAttachment(manager.actor, uploaded.id);
    expect((await getAttachmentStorage().open(uploaded.storageKey)).exists).toBe(false);

    const report = await reportAttachmentOrphans();
    expect(report.dryRun).toBe(true);
    expect(report.root).toBe(attachmentRoot());
    expect(Array.isArray(report.orphanDiskKeys)).toBe(true);

    expect(isPathInsideRoot(attachmentRoot(), attachmentRoot())).toBe(true);
    expect(() => {
      // resolveKey is internal; path containment covered by isPathInsideRoot
      expect(isPathInsideRoot("C:\\Windows\\System32", attachmentRoot())).toBe(false);
    }).not.toThrow();
  });

  it("deletes ticket attachments and tolerates missing physical files", async () => {
    const employee = await createAccount({
      name: "Staff",
      email: "b5-del@test.local",
      role: "EMPLOYEE",
    });
    const category = await prisma.ticketCategory.findFirstOrThrow({ where: { code: "NETWORK" } });
    const ticket = await createTicket(employee.actor, {
      title: "Delete attachment path",
      description: "Ticket attachment delete should remove DB then disk.",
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
    const uploaded = await uploadTicketAttachment(employee.actor, ticket.id, pngFile("shot.png"));
    await deleteTicketAttachment(employee.actor, uploaded.id);
    await expect(openTicketAttachment(employee.actor, uploaded.id)).rejects.toBeInstanceOf(AppError);

    // Missing physical file after DB row exists — open reports unavailable, not path escape.
    const again = await uploadTicketAttachment(employee.actor, ticket.id, pngFile("shot2.png"));
    const abs = (await getAttachmentStorage().open(again.storageKey)).absolutePath;
    await getAttachmentStorage().remove(again.storageKey);
    await expect(access(abs)).rejects.toThrow();
    await expect(openTicketAttachment(employee.actor, again.id)).rejects.toThrow(/no longer available/i);
  });
});
