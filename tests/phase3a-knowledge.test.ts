import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError } from "../src/server/errors";
import { KNOWLEDGE_CATEGORY_SEED } from "../src/server/knowledge/category-seed";
import { canTransitionKnowledge } from "../src/server/knowledge/workflow";
import { nextKnowledgeArticleNumber } from "../src/server/knowledge/numbering";
import {
  approveKnowledgeArticle,
  archiveKnowledgeArticle,
  createKnowledgeArticle,
  getKnowledgeArticle,
  listArticlesForRetrievalIndex,
  listKnowledgeArticleVersions,
  publishKnowledgeArticle,
  rejectKnowledgeArticle,
  restoreKnowledgeArticle,
  searchPublishedKnowledge,
  submitKnowledgeArticle,
  submitKnowledgeArticleFeedback,
  updateKnowledgeArticle,
} from "../src/server/services/knowledge-article-service";
import {
  createKnowledgeCategory,
  listKnowledgeCategories,
} from "../src/server/services/knowledge-category-service";
import { createKnowledgeTag, listKnowledgeTags } from "../src/server/services/knowledge-tag-service";
import { createAccount, prisma, resetDatabase } from "./helpers";

async function seedCategory() {
  return prisma.knowledgeCategory.findFirstOrThrow({
    where: { code: "WIFI", isActive: true },
  });
}

function draftInput(categoryId: string) {
  return {
    title: "Laptop cannot join office Wi-Fi",
    categoryId,
    problemDescription: "Staff laptop fails to authenticate on the corporate SSID.",
    symptoms: "Authentication error after password entry.",
    possibleCauses: "Wrong password, disabled wireless adapter, certificate issue.",
    prerequisites: "User is on site and knows the corporate SSID name.",
    solutionSteps: "1. Confirm SSID visibility.\n2. Forget network and reconnect.\n3. Check adapter status.",
    warnings: "Do not disable endpoint protection.",
    escalationConditions: "Escalate if certificate enrolment fails.",
    keywords: "wifi wireless laptop",
    locale: "BOTH" as const,
    tagNames: ["wifi", "laptop"],
  };
}

describe("Phase 3A knowledge foundation", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(async () => {
    // keep shared client open across files
  });

  it("seeds knowledge categories and supports category/tag management for managers only", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "admin3a@test.local",
      role: "SYSTEM_ADMIN",
    });
    const categories = await listKnowledgeCategories(admin, { activeOnly: true });
    expect(categories.length).toBeGreaterThanOrEqual(KNOWLEDGE_CATEGORY_SEED.length);

    const created = await createKnowledgeCategory(admin, {
      code: "PROJECTOR_KB",
      name: "Projectors",
      description: "Display devices",
      parentId: "",
      isActive: true,
      sortOrder: 140,
    });
    expect(created.code).toBe("PROJECTOR_KB");

    const tag = await createKnowledgeTag(admin, { name: "Display" });
    expect(tag.slug).toBe("display");
    const tags = await listKnowledgeTags(admin);
    expect(tags.some((row) => row.id === tag.id)).toBe(true);

    const { actor: employee } = await createAccount({
      name: "Emp",
      email: "emp-cat@test.local",
      role: "EMPLOYEE",
    });
    await expect(
      createKnowledgeCategory(employee, {
        code: "NOPE",
        name: "Nope",
        description: "",
        parentId: "",
        isActive: true,
        sortOrder: 1,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("creates articles with unique concurrency-safe numbers and versions", async () => {
    const { actor } = await createAccount({
      name: "Manager",
      email: "mgr-create@test.local",
      role: "IT_MANAGER",
    });
    const category = await seedCategory();
    const first = await createKnowledgeArticle(actor, draftInput(category.id));
    const second = await createKnowledgeArticle(actor, {
      ...draftInput(category.id),
      title: "Second Wi-Fi article for numbering",
    });
    expect(first.number).toMatch(/^KB-\d{4}-\d{6}$/);
    expect(second.number).not.toBe(first.number);
    expect(first.status).toBe("DRAFT");
    expect(first.version).toBe(1);

    const year = new Date().getUTCFullYear();
    const a = await prisma.$transaction((tx) => nextKnowledgeArticleNumber(tx));
    const b = await prisma.$transaction((tx) => nextKnowledgeArticleNumber(tx));
    expect(a).toBe(`KB-${year}-000003`);
    expect(b).toBe(`KB-${year}-000004`);

    await updateKnowledgeArticle(actor, first.id, {
      ...draftInput(category.id),
      title: "Laptop cannot join office Wi-Fi (revised)",
      changeSummary: "Clarified steps",
    });
    const versions = await listKnowledgeArticleVersions(actor, first.id);
    expect(versions.length).toBeGreaterThanOrEqual(2);
  });

  it("enforces workflow transitions and published-only retrieval", async () => {
    expect(canTransitionKnowledge("DRAFT", "IN_REVIEW")).toBe(true);
    expect(canTransitionKnowledge("DRAFT", "PUBLISHED")).toBe(false);

    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "mgr-flow@test.local",
      role: "IT_MANAGER",
    });
    const category = await seedCategory();
    const article = await createKnowledgeArticle(manager, draftInput(category.id));

    await expect(publishKnowledgeArticle(manager, article.id)).rejects.toThrow(/Cannot move/);

    await submitKnowledgeArticle(manager, article.id);
    await approveKnowledgeArticle(manager, article.id, { note: "Looks good" });
    const published = await publishKnowledgeArticle(manager, article.id);
    expect(published.status).toBe("PUBLISHED");
    expect(published.publishedAt).toBeTruthy();

    const indexed = await listArticlesForRetrievalIndex({ kind: "user", actor: manager });
    expect(indexed.some((row) => row.id === published.id)).toBe(true);

    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-read@test.local",
      role: "EMPLOYEE",
    });
    const found = await searchPublishedKnowledge(employee, { q: "Wi-Fi" });
    expect(found.total).toBeGreaterThanOrEqual(1);
    expect(found.items[0]?.sourceRef.number).toBe(published.number);

    await archiveKnowledgeArticle(manager, published.id);
    const afterArchive = await listArticlesForRetrievalIndex({ kind: "user", actor: manager });
    expect(afterArchive.some((row) => row.id === published.id)).toBe(false);
    const publishedSearch = await searchPublishedKnowledge(employee, { q: "Wi-Fi" });
    expect(publishedSearch.items.every((row) => row.id !== published.id)).toBe(true);

    const restored = await restoreKnowledgeArticle(manager, published.id);
    expect(restored.status).toBe("DRAFT");
    expect(restored.publishedAt).toBeNull();
  });

  it("rejects unauthorised create/publish and allows technician published read + feedback only", async () => {
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "mgr-rbac@test.local",
      role: "IT_MANAGER",
    });
    const { actor: technician } = await createAccount({
      name: "Tech",
      email: "tech-rbac@test.local",
      role: "TECHNICIAN",
    });
    const { actor: employee } = await createAccount({
      name: "Emp",
      email: "emp-rbac@test.local",
      role: "EMPLOYEE",
    });
    const { actor: head } = await createAccount({
      name: "Head",
      email: "head-rbac@test.local",
      role: "DEPARTMENT_HEAD",
    });
    const category = await seedCategory();

    await expect(createKnowledgeArticle(technician, draftInput(category.id))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(createKnowledgeArticle(employee, draftInput(category.id))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(createKnowledgeArticle(head, draftInput(category.id))).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    const article = await createKnowledgeArticle(manager, draftInput(category.id));
    await submitKnowledgeArticle(manager, article.id);
    await expect(approveKnowledgeArticle(technician, article.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(rejectKnowledgeArticle(employee, article.id)).rejects.toBeInstanceOf(ForbiddenError);

    await approveKnowledgeArticle(manager, article.id);
    await expect(publishKnowledgeArticle(technician, article.id)).rejects.toBeInstanceOf(ForbiddenError);
    const published = await publishKnowledgeArticle(manager, article.id);

    const viewed = await getKnowledgeArticle(technician, published.id);
    expect(viewed.number).toBe(published.number);

    const draft = await createKnowledgeArticle(manager, {
      ...draftInput(category.id),
      title: "Draft only article hidden from readers",
    });
    await expect(getKnowledgeArticle(technician, draft.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getKnowledgeArticle(employee, draft.id)).rejects.toBeInstanceOf(ForbiddenError);

    const feedback = await submitKnowledgeArticleFeedback(technician, published.id, {
      helpful: true,
      comment: "Clear steps",
    });
    expect(feedback.helpful).toBe(true);
    await expect(
      submitKnowledgeArticleFeedback(employee, draft.id, { helpful: false, comment: "" }),
    ).rejects.toThrow(/published/i);
  });

  it("supports reject-to-draft from review", async () => {
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "mgr-reject@test.local",
      role: "IT_MANAGER",
    });
    const category = await seedCategory();
    const article = await createKnowledgeArticle(manager, draftInput(category.id));
    await submitKnowledgeArticle(manager, article.id);
    const rejected = await rejectKnowledgeArticle(manager, article.id, { note: "Add screenshots" });
    expect(rejected.status).toBe("DRAFT");
    const reviews = await prisma.knowledgeArticleReview.findMany({
      where: { articleId: article.id },
      orderBy: { createdAt: "asc" },
    });
    expect(reviews.some((row) => row.action === "rejected")).toBe(true);
  });
});
