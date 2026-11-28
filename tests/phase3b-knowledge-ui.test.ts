import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError } from "../src/server/errors";
import {
  createKnowledgeArticle,
  getKnowledgeDashboardStats,
  publishKnowledgeArticle,
  approveKnowledgeArticle,
  submitKnowledgeArticle,
} from "../src/server/services/knowledge-article-service";
import {
  listKnowledgeAttachments,
  openKnowledgeAttachment,
  uploadKnowledgeAttachment,
} from "../src/server/services/knowledge-attachment-service";
import { createAccount, prisma, resetDatabase } from "./helpers";

async function wifiCategory() {
  return prisma.knowledgeCategory.findFirstOrThrow({ where: { code: "WIFI", isActive: true } });
}

function draft(categoryId: string) {
  return {
    title: "Office Wi-Fi reconnect guide",
    categoryId,
    problemDescription: "User cannot reconnect after password rotation.",
    symptoms: "Authentication failed message.",
    possibleCauses: "Cached credentials.",
    prerequisites: "Corporate SSID available.",
    solutionSteps: "1. Forget network.\n2. Rejoin with new password.",
    warnings: "Do not share passwords.",
    escalationConditions: "Escalate certificate failures.",
    keywords: "wifi",
    locale: "BOTH" as const,
    tagNames: ["wifi"],
  };
}

describe("Phase 3B knowledge UI backend support", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(async () => {});

  it("exposes dashboard stats for managers and readers", async () => {
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "mgr-dash@test.local",
      role: "IT_MANAGER",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-dash@test.local",
      role: "EMPLOYEE",
    });
    const category = await wifiCategory();
    const article = await createKnowledgeArticle(manager, draft(category.id));
    await submitKnowledgeArticle(manager, article.id);
    await approveKnowledgeArticle(manager, article.id);
    await publishKnowledgeArticle(manager, article.id);

    const manage = await getKnowledgeDashboardStats(manager);
    expect(manage.mode).toBe("manage");
    if (manage.mode === "manage") {
      expect(manage.published).toBeGreaterThanOrEqual(1);
      expect(manage.total).toBeGreaterThanOrEqual(1);
    }

    const reader = await getKnowledgeDashboardStats(employee);
    expect(reader.mode).toBe("reader");
    expect(reader.published).toBeGreaterThanOrEqual(1);
  });

  it("uploads and opens knowledge attachments with authorisation", async () => {
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "mgr-att@test.local",
      role: "IT_MANAGER",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-att@test.local",
      role: "EMPLOYEE",
    });
    const category = await wifiCategory();
    const article = await createKnowledgeArticle(manager, draft(category.id));

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const file = new File([png], "guide.png", { type: "image/png" });
    const uploaded = await uploadKnowledgeAttachment(manager, article.id, file);
    expect(uploaded.originalName).toBe("guide.png");

    await expect(uploadKnowledgeAttachment(employee, article.id, file)).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    const listed = await listKnowledgeAttachments(manager, article.id);
    expect(listed.some((row) => row.id === uploaded.id)).toBe(true);

    await submitKnowledgeArticle(manager, article.id);
    await approveKnowledgeArticle(manager, article.id);
    const published = await publishKnowledgeArticle(manager, article.id);

    const opened = await openKnowledgeAttachment(employee, uploaded.id);
    expect(opened.attachment.id).toBe(uploaded.id);

    // Draft visibility still blocked for employee on unpublished articles; published allows download.
    expect(published.status).toBe("PUBLISHED");
  });
});
