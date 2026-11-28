import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError, AppError } from "../src/server/errors";
import {
  inspectSystemRolePermissionDrift,
  proposeSystemRolePermissionReconciliation,
} from "../src/server/access/role-permission-audit";
import { ROLE_TEMPLATES, type RoleKey } from "../src/server/access/catalog";
import { contentDispositionAttachment, asciiDownloadFilename } from "../src/server/http/download-filename";
import { isPathInsideRoot } from "../src/server/storage/local-private";
import { canMutateKnowledgeAttachments } from "../src/server/knowledge/attachment-policy";
import {
  approveKnowledgeArticle,
  createKnowledgeArticle,
  getKnowledgeArticle,
  getKnowledgeDashboardStats,
  listArticlesForRetrievalIndex,
  listKnowledgeArticles,
  publishKnowledgeArticle,
  submitKnowledgeArticle,
} from "../src/server/services/knowledge-article-service";
import {
  createKnowledgeCategory,
  listKnowledgeCategories,
} from "../src/server/services/knowledge-category-service";
import { createKnowledgeTag, listKnowledgeTags } from "../src/server/services/knowledge-tag-service";
import {
  openKnowledgeAttachment,
  uploadKnowledgeAttachment,
} from "../src/server/services/knowledge-attachment-service";
import { createAccount, prisma, resetDatabase } from "./helpers";

async function wifiCategory() {
  return prisma.knowledgeCategory.findFirstOrThrow({ where: { code: "WIFI", isActive: true } });
}

function draft(categoryId: string, title = "Phase 3B.1 hardening article") {
  return {
    title,
    categoryId,
    problemDescription: "User reports VPN disconnect after sleep.",
    symptoms: "Connection drops when lid closed.",
    possibleCauses: "Sleep mode network stack.",
    prerequisites: "Corporate VPN client installed.",
    solutionSteps: "1. Disable adaptive sleep.\n2. Reconnect VPN.",
    warnings: "Do not disable endpoint protection.",
    escalationConditions: "Escalate certificate failures.",
    keywords: "vpn sleep",
    locale: "BOTH" as const,
    tagNames: ["vpn"],
  };
}

function pngFile(name = "guide.png") {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  return new File([png], name, { type: "image/png" });
}

describe("Phase 3B.1 security hardening", () => {
  beforeEach(async () => {
    await resetDatabase();
    delete process.env.KNOWLEDGE_INDEX_JOB_SECRET;
  });

  afterEach(async () => {
    delete process.env.KNOWLEDGE_INDEX_JOB_SECRET;
  });

  it("KB-R01: retrieval index requires knowledge.read user or configured system job", async () => {
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "mgr-r01@test.local",
      role: "IT_MANAGER",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-r01@test.local",
      role: "EMPLOYEE",
    });
    const category = await wifiCategory();
    const article = await createKnowledgeArticle(manager, draft(category.id));
    await submitKnowledgeArticle(manager, article.id);
    await approveKnowledgeArticle(manager, article.id);
    await publishKnowledgeArticle(manager, article.id);

    await expect(listArticlesForRetrievalIndex({ kind: "user", actor: employee })).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    const asManager = await listArticlesForRetrievalIndex({ kind: "user", actor: manager });
    expect(asManager.some((row) => row.id === article.id)).toBe(true);

    await expect(
      listArticlesForRetrievalIndex({ kind: "system_job", secret: "too-short" }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    process.env.KNOWLEDGE_INDEX_JOB_SECRET = "phase3b1-index-secret-ok";
    await expect(
      listArticlesForRetrievalIndex({ kind: "system_job", secret: "wrong-secret-value" }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const asJob = await listArticlesForRetrievalIndex({
      kind: "system_job",
      secret: "phase3b1-index-secret-ok",
    });
    expect(asJob.some((row) => row.id === article.id)).toBe(true);
    expect(asJob.every((row) => !("author" in row))).toBe(true);
  });

  it("KB-R02: attachments cannot change after draft; publish records attachment set", async () => {
    expect(canMutateKnowledgeAttachments("DRAFT")).toBe(true);
    expect(canMutateKnowledgeAttachments("APPROVED")).toBe(false);
    expect(canMutateKnowledgeAttachments("PUBLISHED")).toBe(false);

    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "mgr-r02@test.local",
      role: "IT_MANAGER",
    });
    const category = await wifiCategory();
    const article = await createKnowledgeArticle(manager, draft(category.id));
    const uploaded = await uploadKnowledgeAttachment(manager, article.id, pngFile());

    await submitKnowledgeArticle(manager, article.id);
    await expect(uploadKnowledgeAttachment(manager, article.id, pngFile("late.png"))).rejects.toBeInstanceOf(
      AppError,
    );

    await approveKnowledgeArticle(manager, article.id);
    await expect(uploadKnowledgeAttachment(manager, article.id, pngFile("approved.png"))).rejects.toBeInstanceOf(
      AppError,
    );

    await publishKnowledgeArticle(manager, article.id);
    await expect(uploadKnowledgeAttachment(manager, article.id, pngFile("published.png"))).rejects.toBeInstanceOf(
      AppError,
    );

    const audits = await prisma.auditLog.findMany({
      where: {
        entityId: article.id,
        action: "knowledge_article.published_attachment_set",
      },
    });
    expect(audits).toHaveLength(1);
    const metadata = audits[0]?.metadata as { attachments?: Array<{ id: string }> } | null;
    expect(metadata?.attachments?.some((row) => row.id === uploaded.id)).toBe(true);
  });

  it("KB-R03: local storage root containment rejects sibling prefix paths", () => {
    const root = path.resolve("C:\\data\\attachments");
    expect(isPathInsideRoot(path.resolve("C:\\data\\attachments\\knowledge\\a.png"), root)).toBe(true);
    expect(isPathInsideRoot(path.resolve("C:\\data\\attachments2\\leak.png"), root)).toBe(false);
    expect(isPathInsideRoot(path.resolve("C:\\data\\attachments"), root)).toBe(true);
  });

  it("KB-R05: published-only readers do not receive author email", async () => {
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "mgr-r05@test.local",
      role: "IT_MANAGER",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-r05@test.local",
      role: "EMPLOYEE",
    });
    const category = await wifiCategory();
    const article = await createKnowledgeArticle(manager, draft(category.id));
    await submitKnowledgeArticle(manager, article.id);
    await approveKnowledgeArticle(manager, article.id);
    const published = await publishKnowledgeArticle(manager, article.id);

    const forManager = await getKnowledgeArticle(manager, published.id);
    expect(forManager.author.email).toBe("mgr-r05@test.local");

    const forEmployee = await getKnowledgeArticle(employee, published.id);
    expect(forEmployee.author.email).toBeNull();
    expect(forEmployee.author.name).toBe("Manager");
  });

  it("KB-R06: Content-Disposition uses ASCII fallback and RFC 5987 filename*", () => {
    expect(asciiDownloadFilename("../../evil\r\nname.pdf")).toBe("evil_name.pdf");
    const header = contentDispositionAttachment('laporan "akhir".pdf');
    expect(header).toContain('filename="laporan _akhir_.pdf"');
    expect(header).toContain("filename*=UTF-8''");
    expect(header.startsWith("attachment;")).toBe(true);
    expect(header.includes("\r")).toBe(false);
    expect(header.includes("\n")).toBe(false);
  });

  it("KB-R04: fresh sync has no system-role permission drift vs templates", async () => {
    const drift = await inspectSystemRolePermissionDrift();
    for (const row of drift) {
      expect(row.missingKeys, `${row.roleKey} missing`).toEqual([]);
      expect(row.excessKeys, `${row.roleKey} excess`).toEqual([]);
    }
    const proposal = await proposeSystemRolePermissionReconciliation();
    expect(proposal.policy).toMatch(/Additive sync/i);
    expect(proposal.steps.length).toBeGreaterThanOrEqual(3);
  });

  it("KB-R09: five-role knowledge access matrix (service-level)", async () => {
    const roles = [
      "SYSTEM_ADMIN",
      "IT_MANAGER",
      "TECHNICIAN",
      "EMPLOYEE",
      "DEPARTMENT_HEAD",
    ] as const satisfies readonly RoleKey[];

    const accounts = {} as Record<(typeof roles)[number], Awaited<ReturnType<typeof createAccount>>>;
    for (const role of roles) {
      accounts[role] = await createAccount({
        name: role,
        email: `${role.toLowerCase()}@r09.test.local`,
        role,
      });
    }

    const category = await wifiCategory();
    const managers = ["SYSTEM_ADMIN", "IT_MANAGER"] as const;
    const readers = ["TECHNICIAN", "EMPLOYEE", "DEPARTMENT_HEAD"] as const;

    for (const role of managers) {
      const stats = await getKnowledgeDashboardStats(accounts[role].actor);
      expect(stats.mode).toBe("manage");
      await expect(listKnowledgeArticles(accounts[role].actor, {})).resolves.toBeTruthy();
      await expect(listKnowledgeCategories(accounts[role].actor, {})).resolves.toBeTruthy();
      await expect(listKnowledgeTags(accounts[role].actor)).resolves.toBeTruthy();
    }

    for (const role of readers) {
      const stats = await getKnowledgeDashboardStats(accounts[role].actor);
      expect(stats.mode).toBe("reader");
      await expect(
        createKnowledgeArticle(accounts[role].actor, draft(category.id, `${role} create`)),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        createKnowledgeCategory(accounts[role].actor, {
          code: `X_${role.slice(0, 4)}`,
          name: "Nope",
          description: "",
          parentId: "",
          isActive: true,
          sortOrder: 1,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        createKnowledgeTag(accounts[role].actor, { name: `${role}-tag` }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    }

    const article = await createKnowledgeArticle(
      accounts.IT_MANAGER.actor,
      draft(category.id, "R09 published matrix"),
    );
    const attachment = await uploadKnowledgeAttachment(
      accounts.IT_MANAGER.actor,
      article.id,
      pngFile("r09.png"),
    );

    for (const role of readers) {
      await expect(getKnowledgeArticle(accounts[role].actor, article.id)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      await expect(openKnowledgeAttachment(accounts[role].actor, attachment.id)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }

    await submitKnowledgeArticle(accounts.IT_MANAGER.actor, article.id);
    for (const role of readers) {
      await expect(approveKnowledgeArticle(accounts[role].actor, article.id)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      await expect(publishKnowledgeArticle(accounts[role].actor, article.id)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }

    await approveKnowledgeArticle(accounts.IT_MANAGER.actor, article.id);
    const published = await publishKnowledgeArticle(accounts.IT_MANAGER.actor, article.id);

    for (const role of readers) {
      const viewed = await getKnowledgeArticle(accounts[role].actor, published.id);
      expect(viewed.status).toBe("PUBLISHED");
      expect(viewed.author.email).toBeNull();
      const opened = await openKnowledgeAttachment(accounts[role].actor, attachment.id);
      expect(opened.attachment.id).toBe(attachment.id);
    }

    // Template sanity: reader roles only have published + feedback knowledge grants.
    for (const role of readers) {
      const template = ROLE_TEMPLATES[role].permissions;
      expect(template).toContain("knowledge.read_published");
      expect(template).not.toContain("knowledge.create");
      expect(template).not.toContain("knowledge.approve");
      expect(template).not.toContain("knowledge.publish");
    }
  });
});
