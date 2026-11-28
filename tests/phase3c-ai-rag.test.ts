import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AiError } from "../src/server/ai/errors";
import { areExternalAiCallsAllowed } from "../src/server/ai/external-guard";
import {
  minimisePersonalInformation,
  prepareArticleChunks,
  serialiseArticleForProvider,
} from "../src/server/ai/prepare-content";
import { createChatProvider, createEmbeddingProvider } from "../src/server/ai/providers/factory";
import { MockEmbeddingProvider } from "../src/server/ai/providers/mock";
import { OpenAiChatProvider } from "../src/server/ai/providers/openai";
import { assertSameEmbeddingSpace, cosineSimilarity } from "../src/server/ai/similarity";
import { ForbiddenError } from "../src/server/errors";
import { redact } from "../src/server/redact";
import {
  getAiRuntimeStatus,
  getAiUsageSummary,
  updateAiConfiguration,
} from "../src/server/services/ai-configuration-service";
import { reindexPublishedArticle } from "../src/server/services/ai-indexing-service";
import { generateGroundedAnswer } from "../src/server/services/ai-orchestration-service";
import { retrieveKnowledgeForRag } from "../src/server/services/ai-retrieval-service";
import {
  approveKnowledgeArticle,
  archiveKnowledgeArticle,
  createKnowledgeArticle,
  publishKnowledgeArticle,
  submitKnowledgeArticle,
} from "../src/server/services/knowledge-article-service";
import { createAccount, prisma, resetDatabase } from "./helpers";

async function wifiCategory() {
  return prisma.knowledgeCategory.findFirstOrThrow({ where: { code: "WIFI", isActive: true } });
}

function draft(categoryId: string, title = "VPN drops after sleep") {
  return {
    title,
    categoryId,
    problemDescription: "Corporate VPN disconnects when the laptop sleeps. Contact it-help@corp.example if stuck.",
    symptoms: "Connection drops after lid close.",
    possibleCauses: "Sleep mode network stack.",
    prerequisites: "VPN client installed.",
    solutionSteps: "1. Disable adaptive sleep.\n2. Reconnect VPN.",
    warnings: "Do not disable endpoint protection.",
    escalationConditions: "Escalate certificate failures.",
    keywords: "vpn sleep laptop",
    locale: "BOTH" as const,
    tagNames: ["vpn"],
  };
}

async function enableMockAi(adminActor: Awaited<ReturnType<typeof createAccount>>["actor"]) {
  return updateAiConfiguration(adminActor, {
    enabled: true,
    chatProviderKey: "mock",
    chatModel: "mock-chat-v1",
    embeddingProviderKey: "mock",
    embeddingModel: "mock-embed-v1",
    embeddingDimensions: 32,
    embeddingVersion: "v1",
    maxRequestsPerUserPerHour: 60,
    requestTimeoutMs: 10_000,
    minRetrievalScore: 0.05,
  });
}

async function publishArticle(manager: Awaited<ReturnType<typeof createAccount>>["actor"], title?: string) {
  const category = await wifiCategory();
  const article = await createKnowledgeArticle(manager, draft(category.id, title));
  await submitKnowledgeArticle(manager, article.id);
  await approveKnowledgeArticle(manager, article.id);
  return publishKnowledgeArticle(manager, article.id);
}

describe("Phase 3C AI provider + RAG foundation", () => {
  beforeEach(async () => {
    await resetDatabase();
    delete process.env.AI_ALLOW_EXTERNAL_PROVIDERS;
    delete process.env.OPENAI_API_KEY;
  });

  afterEach(() => {
    delete process.env.AI_ALLOW_EXTERNAL_PROVIDERS;
    delete process.env.OPENAI_API_KEY;
  });

  it("keeps AI disabled by default and hides secrets from runtime status", async () => {
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-ai@test.local",
      role: "EMPLOYEE",
    });
    const status = await getAiRuntimeStatus(employee);
    expect(status.enabled).toBe(false);
    expect(status.externalCallsAllowed).toBe(false);
    expect(JSON.stringify(status)).not.toMatch(/sk-[a-z0-9]+/i);
    expect(status).not.toHaveProperty("apiKey");
    expect(status).not.toHaveProperty("openaiApiKey");
    expect(areExternalAiCallsAllowed()).toBe(false);
  });

  it("restricts configuration to SYSTEM_ADMIN and analytics to managers", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "admin-ai@test.local",
      role: "SYSTEM_ADMIN",
    });
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "mgr-ai@test.local",
      role: "IT_MANAGER",
    });
    const { actor: tech } = await createAccount({
      name: "Tech",
      email: "tech-ai@test.local",
      role: "TECHNICIAN",
    });

    await expect(
      updateAiConfiguration(manager, {
        enabled: true,
        chatProviderKey: "mock",
        chatModel: "mock-chat-v1",
        embeddingProviderKey: "mock",
        embeddingModel: "mock-embed-v1",
        embeddingDimensions: 32,
        embeddingVersion: "v1",
        maxRequestsPerUserPerHour: 10,
        requestTimeoutMs: 5000,
        minRetrievalScore: 0.1,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await enableMockAi(admin);
    await expect(getAiUsageSummary(tech)).rejects.toBeInstanceOf(ForbiddenError);
    const summary = await getAiUsageSummary(manager);
    expect(summary.rows.length).toBeGreaterThanOrEqual(0);
  });

  it("routes providers explicitly and never silently falls back", async () => {
    const disabledChat = createChatProvider({
      enabled: false,
      chatProviderKey: "openai",
      chatModel: "gpt-test",
      embeddingProviderKey: "openai",
      embeddingModel: "emb",
      embeddingDimensions: 32,
      embeddingVersion: "v1",
    });
    expect(disabledChat.key).toBe("disabled");
    await expect(disabledChat.chat({ messages: [], timeoutMs: 1000 })).rejects.toMatchObject({
      code: "disabled",
    });

    const openai = new OpenAiChatProvider("gpt-test");
    process.env.OPENAI_API_KEY = "sk-test-not-real";
    await expect(openai.chat({ messages: [{ role: "user", content: "hi" }], timeoutMs: 1000 })).rejects.toMatchObject({
      code: "external_calls_blocked",
    });

    const mock = createChatProvider({
      enabled: true,
      chatProviderKey: "mock",
      chatModel: "mock-chat-v1",
      embeddingProviderKey: "mock",
      embeddingModel: "mock-embed-v1",
      embeddingDimensions: 32,
      embeddingVersion: "v1",
    });
    expect(mock.key).toBe("mock");
  });

  it("redacts credentials and strips PII from prepared RAG content", () => {
    expect(redact({ apiKey: "secret", openai_api_key: "x", ok: 1 })).toEqual({
      apiKey: "[redacted]",
      openai_api_key: "[redacted]",
      ok: 1,
    });
    const cleaned = minimisePersonalInformation("Email it-help@corp.example or call +60 12-345 6789");
    expect(cleaned).not.toContain("@");
    expect(cleaned).toContain("[redacted-email]");

    const chunks = prepareArticleChunks({
      id: "a1",
      number: "KB-2026-000001",
      title: "Wi-Fi guide",
      locale: "EN",
      problemDescription: "User cannot join. Contact alice@example.com",
      symptoms: null,
      possibleCauses: null,
      prerequisites: null,
      solutionSteps: "Reconnect.",
      warnings: null,
      escalationConditions: null,
      keywords: null,
      author: { email: "author@example.com", name: "Author" },
      attachments: [{ id: "att" }],
    });
    expect(chunks.some((chunk) => chunk.content.includes("@"))).toBe(false);
    expect(JSON.stringify(chunks)).not.toContain("author@");
    expect(JSON.stringify(chunks)).not.toContain("att");

    const serialised = serialiseArticleForProvider({
      id: "a1",
      number: "KB-2026-000001",
      title: "Wi-Fi",
      locale: "EN",
      problemDescription: "x",
      symptoms: null,
      possibleCauses: null,
      prerequisites: null,
      solutionSteps: "y",
      warnings: null,
      escalationConditions: null,
      keywords: null,
      author: { email: "author@example.com" },
    });
    expect(serialised).not.toHaveProperty("author");
  });

  it("indexes published articles with mock embeddings and retrieves with attribution", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "admin-rag@test.local",
      role: "SYSTEM_ADMIN",
    });
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "mgr-rag@test.local",
      role: "IT_MANAGER",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-rag@test.local",
      role: "EMPLOYEE",
    });

    await enableMockAi(admin);
    const published = await publishArticle(manager, "Office VPN reconnect guide");
    await reindexPublishedArticle(published.id, manager.id);

    const chunks = await prisma.documentChunk.findMany({ where: { articleId: published.id } });
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every((chunk) => chunk.isActive)).toBe(true);
    const embeddings = await prisma.documentEmbedding.findMany({
      where: { chunk: { articleId: published.id } },
    });
    expect(embeddings.length).toBe(chunks.length);
    expect(embeddings[0]?.dimensions).toBe(32);

    const retrieved = await retrieveKnowledgeForRag(employee, "VPN disconnect after sleep");
    expect(retrieved.items.length).toBeGreaterThan(0);
    expect(retrieved.items[0]?.number).toBe(published.number);
    expect(retrieved.items[0]?.title).toContain("VPN");

    const answer = await generateGroundedAnswer(employee, "How do I fix VPN after sleep?");
    expect(answer.provider).toBe("mock");
    expect(answer.sources.some((source) => source.number === published.number)).toBe(true);
    expect(answer.text).toContain(published.number);
  });

  it("excludes archived content and does not index drafts", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "admin-arch@test.local",
      role: "SYSTEM_ADMIN",
    });
    const { actor: manager } = await createAccount({
      name: "Manager",
      email: "mgr-arch@test.local",
      role: "IT_MANAGER",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-arch@test.local",
      role: "EMPLOYEE",
    });
    await enableMockAi(admin);

    const category = await wifiCategory();
    const draftArticle = await createKnowledgeArticle(manager, draft(category.id, "Draft only secret"));
    await reindexPublishedArticle(draftArticle.id, manager.id);
    expect(await prisma.documentChunk.count({ where: { articleId: draftArticle.id } })).toBe(0);

    const published = await publishArticle(manager, "Published projector guide");
    await reindexPublishedArticle(published.id, manager.id);
    await archiveKnowledgeArticle(manager, published.id);

    const remaining = await prisma.documentChunk.count({ where: { articleId: published.id } });
    expect(remaining).toBe(0);

    const retrieved = await retrieveKnowledgeForRag(employee, "projector guide");
    expect(retrieved.items.every((item) => item.articleId !== published.id)).toBe(true);
  });

  it("enforces embedding dimension/model consistency", async () => {
    const left = { provider: "mock", model: "a", dimensions: 32, embeddingVersion: "v1" };
    const right = { provider: "mock", model: "a", dimensions: 64, embeddingVersion: "v1" };
    expect(assertSameEmbeddingSpace(left, left)).toBe(true);
    expect(assertSameEmbeddingSpace(left, right)).toBe(false);

    const provider = new MockEmbeddingProvider("mock-embed-v1", 32, "v1");
    const result = await provider.embed({ texts: ["hello"], timeoutMs: 1000 });
    expect(result.dimensions).toBe(32);
    expect(result.vectors[0]).toHaveLength(32);
    expect(cosineSimilarity(result.vectors[0]!, result.vectors[0]!)).toBeCloseTo(1);

    const other = createEmbeddingProvider({
      enabled: true,
      chatProviderKey: "mock",
      chatModel: "mock-chat-v1",
      embeddingProviderKey: "mock",
      embeddingModel: "mock-embed-v1",
      embeddingDimensions: 16,
      embeddingVersion: "v1",
    });
    const otherResult = await other.embed({ texts: ["hello"], timeoutMs: 1000 });
    expect(otherResult.dimensions).toBe(16);
  });

  it("rate limits excessive AI retrieve requests", async () => {
    const { actor: admin } = await createAccount({
      name: "Admin",
      email: "admin-rl@test.local",
      role: "SYSTEM_ADMIN",
    });
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-rl@test.local",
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
      maxRequestsPerUserPerHour: 2,
      requestTimeoutMs: 5000,
      minRetrievalScore: 0.01,
    });

    await retrieveKnowledgeForRag(employee, "one");
    await retrieveKnowledgeForRag(employee, "two");
    await expect(retrieveKnowledgeForRag(employee, "three")).rejects.toMatchObject({
      code: "rate_limited",
    });
  });

  it("does not expose unrestricted retrieval index via ordinary employees", async () => {
    const { actor: employee } = await createAccount({
      name: "Employee",
      email: "emp-idx@test.local",
      role: "EMPLOYEE",
    });
    const { listArticlesForRetrievalIndex } = await import(
      "../src/server/services/knowledge-article-service"
    );
    await expect(
      listArticlesForRetrievalIndex({ kind: "user", actor: employee }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("blocks external provider adapters even when keys are present", async () => {
    process.env.OPENAI_API_KEY = "sk-present";
    process.env.AI_ALLOW_EXTERNAL_PROVIDERS = "false";
    const chat = createChatProvider({
      enabled: true,
      chatProviderKey: "openai",
      chatModel: "gpt-4o-mini",
      embeddingProviderKey: "openai",
      embeddingModel: "text-embedding-3-small",
      embeddingDimensions: 1536,
      embeddingVersion: "v1",
    });
    await expect(
      chat.chat({ messages: [{ role: "user", content: "ping" }], timeoutMs: 1000 }),
    ).rejects.toBeInstanceOf(AiError);
  });
});
