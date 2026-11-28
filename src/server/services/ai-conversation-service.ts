import "server-only";

import { ZodError } from "zod";
import type { Actor } from "@/server/access/types";
import { assertCanUseAi, assertOwnsConversation } from "@/server/ai/conversation-access";
import { AiError, safeAiErrorMessage } from "@/server/ai/errors";
import type { ChatMessage, RetrievedContextItem } from "@/server/ai/types";
import { writeAudit } from "@/server/audit";
import { prisma } from "@/server/db";
import { AppError, ForbiddenError } from "@/server/errors";
import { titleFromFirstMessage } from "@/lib/ai-assistant";
import { generateGroundedAnswer } from "@/server/services/ai-orchestration-service";
import { getAiRuntimeStatus } from "@/server/services/ai-configuration-service";
import {
  aiMessageFeedbackSchema,
  createAiConversationSchema,
  renameAiConversationSchema,
  sendAiMessageSchema,
} from "@/server/validators/ai-assistant";
import { zodFieldErrors } from "@/server/validators/common";

const PAGE_SIZE = 20;
const HISTORY_LIMIT = 12;

function parseOrThrow<T>(schema: { parse: (input: unknown) => T }, input: unknown, message: string): T {
  try {
    return schema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw Object.assign(new AppError(message), { fieldErrors: zodFieldErrors(error) });
    }
    throw error;
  }
}

function publicSourceRefs(sources: RetrievedContextItem[]) {
  return sources.map((source) => ({
    articleId: source.articleId,
    number: source.number,
    title: source.title,
    excerpt: source.excerpt.slice(0, 280),
    score: Number(source.score.toFixed(4)),
    locale: source.locale,
  }));
}

function mapMessage(message: {
  id: string;
  role: "USER" | "ASSISTANT";
  content: string;
  status: "COMPLETE" | "FAILED";
  provider: string | null;
  model: string | null;
  requestId: string | null;
  sourceRefs: unknown;
  errorCode: string | null;
  createdAt: Date;
  feedback?: { helpful: boolean; comment: string | null } | null;
}) {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    status: message.status,
    provider: message.provider,
    model: message.model,
    requestId: message.requestId,
    sourceRefs: Array.isArray(message.sourceRefs) ? message.sourceRefs : [],
    errorCode: message.errorCode,
    createdAt: message.createdAt,
    feedback: message.feedback
      ? { helpful: message.feedback.helpful, comment: message.feedback.comment }
      : null,
  };
}

export async function createAiConversation(actor: Actor, input: unknown = {}) {
  assertCanUseAi(actor);
  const data = parseOrThrow(createAiConversationSchema, input, "Check the conversation details.");
  const title = data.title?.trim() || "New conversation";
  const created = await prisma.aiConversation.create({
    data: {
      userId: actor.id,
      title,
      status: "ACTIVE",
    },
  });
  await writeAudit(prisma, {
    actorId: actor.id,
    action: "ai.conversation.created",
    entityType: "ai_conversation",
    entityId: created.id,
    summary: "AI conversation created.",
  });
  return created;
}

export async function listAiConversations(actor: Actor, query?: { page?: number }) {
  assertCanUseAi(actor);
  const page = query?.page && query.page > 0 ? query.page : 1;
  const where = { userId: actor.id, status: "ACTIVE" as const };
  const [total, items] = await Promise.all([
    prisma.aiConversation.count({ where }),
    prisma.aiConversation.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        title: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
      },
    }),
  ]);
  return { items, total, page, pageSize: PAGE_SIZE };
}

export async function getAiConversation(actor: Actor, conversationId: string) {
  assertCanUseAi(actor);
  const conversation = await prisma.aiConversation.findUnique({
    where: { id: conversationId },
    include: {
      messages: {
        orderBy: { createdAt: "asc" },
        include: {
          feedback: {
            select: { helpful: true, comment: true, userId: true },
          },
        },
      },
    },
  });
  if (!conversation || conversation.status === "ARCHIVED") {
    throw new AppError("Conversation not found.");
  }
  assertOwnsConversation(actor, conversation);
  return {
    id: conversation.id,
    title: conversation.title,
    status: conversation.status,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    messages: conversation.messages.map((message) =>
      mapMessage({
        ...message,
        feedback:
          message.feedback && message.feedback.userId === actor.id
            ? { helpful: message.feedback.helpful, comment: message.feedback.comment }
            : null,
      }),
    ),
  };
}

export async function renameAiConversation(actor: Actor, conversationId: string, input: unknown) {
  assertCanUseAi(actor);
  const data = parseOrThrow(renameAiConversationSchema, input, "Check the title.");
  const existing = await prisma.aiConversation.findUnique({ where: { id: conversationId } });
  if (!existing || existing.status === "ARCHIVED") throw new AppError("Conversation not found.");
  assertOwnsConversation(actor, existing);
  const updated = await prisma.aiConversation.update({
    where: { id: conversationId },
    data: { title: data.title },
  });
  await writeAudit(prisma, {
    actorId: actor.id,
    action: "ai.conversation.renamed",
    entityType: "ai_conversation",
    entityId: updated.id,
    summary: "AI conversation renamed.",
  });
  return updated;
}

export async function deleteAiConversation(actor: Actor, conversationId: string) {
  assertCanUseAi(actor);
  const existing = await prisma.aiConversation.findUnique({ where: { id: conversationId } });
  if (!existing || existing.status === "ARCHIVED") throw new AppError("Conversation not found.");
  assertOwnsConversation(actor, existing);
  await prisma.aiConversation.update({
    where: { id: conversationId },
    data: { status: "ARCHIVED" },
  });
  await writeAudit(prisma, {
    actorId: actor.id,
    action: "ai.conversation.archived",
    entityType: "ai_conversation",
    entityId: conversationId,
    summary: "AI conversation deleted.",
  });
  return { id: conversationId };
}

export async function sendAiConversationMessage(
  actor: Actor,
  conversationId: string,
  input: unknown,
) {
  assertCanUseAi(actor);
  const data = parseOrThrow(sendAiMessageSchema, input, "Check your message.");
  const conversation = await prisma.aiConversation.findUnique({
    where: { id: conversationId },
    include: {
      messages: {
        orderBy: { createdAt: "desc" },
        take: HISTORY_LIMIT,
        select: { role: true, content: true, status: true },
      },
    },
  });
  if (!conversation || conversation.status === "ARCHIVED") {
    throw new AppError("Conversation not found.");
  }
  assertOwnsConversation(actor, conversation);

  const status = await getAiRuntimeStatus(actor);
  if (!status.enabled) {
    throw new AiError("The AI Assistant is currently disabled.", "disabled");
  }

  const userMessage = await prisma.aiConversationMessage.create({
    data: {
      conversationId,
      role: "USER",
      content: data.content,
      status: "COMPLETE",
    },
  });

  if (conversation.title === "New conversation") {
    await prisma.aiConversation.update({
      where: { id: conversationId },
      data: { title: titleFromFirstMessage(data.content) },
    });
  } else {
    await prisma.aiConversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });
  }

  const history: ChatMessage[] = [...conversation.messages]
    .reverse()
    .filter((message) => message.status === "COMPLETE")
    .map((message) => ({
      role: message.role === "USER" ? ("user" as const) : ("assistant" as const),
      content: message.content,
    }));

  try {
    const answer = await generateGroundedAnswer(actor, data.content, history);
    const assistantMessage = await prisma.aiConversationMessage.create({
      data: {
        conversationId,
        role: "ASSISTANT",
        content: answer.text,
        status: "COMPLETE",
        provider: answer.provider,
        model: answer.model,
        requestId: answer.requestId,
        sourceRefs: publicSourceRefs(answer.sources),
      },
    });
    await prisma.aiConversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });
    return {
      userMessage: mapMessage(userMessage),
      assistantMessage: mapMessage(assistantMessage),
    };
  } catch (error) {
    const code = error instanceof AiError ? error.code : "provider_error";
    const message = safeAiErrorMessage(error);
    const failed = await prisma.aiConversationMessage.create({
      data: {
        conversationId,
        role: "ASSISTANT",
        content: message,
        status: "FAILED",
        errorCode: code,
      },
    });
    if (error instanceof AiError || error instanceof ForbiddenError || error instanceof AppError) {
      throw Object.assign(error, { failedMessageId: failed.id });
    }
    throw Object.assign(new AiError(message, "provider_error"), { failedMessageId: failed.id });
  }
}

export async function submitAiMessageFeedback(
  actor: Actor,
  messageId: string,
  input: unknown,
) {
  assertCanUseAi(actor);
  const data = parseOrThrow(aiMessageFeedbackSchema, input, "Check the feedback.");
  const message = await prisma.aiConversationMessage.findUnique({
    where: { id: messageId },
    include: { conversation: true },
  });
  if (!message || message.conversation.status === "ARCHIVED") {
    throw new AppError("Message not found.");
  }
  assertOwnsConversation(actor, message.conversation);
  if (message.role !== "ASSISTANT" || message.status !== "COMPLETE") {
    throw new AppError("Feedback is only available for completed assistant replies.");
  }

  const feedback = await prisma.aiMessageFeedback.upsert({
    where: { messageId },
    create: {
      messageId,
      userId: actor.id,
      helpful: data.helpful,
      comment: data.comment?.trim() || null,
    },
    update: {
      helpful: data.helpful,
      comment: data.comment?.trim() || null,
      userId: actor.id,
    },
  });

  return {
    messageId,
    helpful: feedback.helpful,
    comment: feedback.comment,
  };
}
