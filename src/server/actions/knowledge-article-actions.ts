"use server";

import { redirect } from "next/navigation";
import { toActionState, type ActionState } from "@/server/actions/state";
import { requirePagePermission } from "@/server/auth/current-user";
import { readString } from "@/server/forms";
import {
  approveKnowledgeArticle,
  archiveKnowledgeArticle,
  createKnowledgeArticle,
  publishKnowledgeArticle,
  rejectKnowledgeArticle,
  restoreKnowledgeArticle,
  submitKnowledgeArticle,
  submitKnowledgeArticleFeedback,
  updateKnowledgeArticle,
} from "@/server/services/knowledge-article-service";
import {
  deleteKnowledgeAttachment,
  uploadKnowledgeAttachment,
} from "@/server/services/knowledge-attachment-service";

function tagNamesFrom(formData: FormData) {
  const raw = readString(formData, "tagNames");
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function articlePayload(formData: FormData) {
  return {
    title: readString(formData, "title"),
    categoryId: readString(formData, "categoryId"),
    problemDescription: readString(formData, "problemDescription"),
    symptoms: readString(formData, "symptoms"),
    possibleCauses: readString(formData, "possibleCauses"),
    prerequisites: readString(formData, "prerequisites"),
    solutionSteps: readString(formData, "solutionSteps"),
    warnings: readString(formData, "warnings"),
    escalationConditions: readString(formData, "escalationConditions"),
    keywords: readString(formData, "keywords"),
    locale: readString(formData, "locale") || "BOTH",
    tagNames: tagNamesFrom(formData),
  };
}

export async function createKnowledgeArticleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("knowledge.create");
    const created = await createKnowledgeArticle(actor, articlePayload(formData));
    redirect(`/knowledge/${created.id}?notice=knowledge-created`);
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateKnowledgeArticleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("knowledge.update");
    const id = readString(formData, "articleId");
    const updated = await updateKnowledgeArticle(actor, id, {
      ...articlePayload(formData),
      changeSummary: readString(formData, "changeSummary"),
    });
    redirect(`/knowledge/${updated.id}?notice=knowledge-updated`);
  } catch (error) {
    return toActionState(error);
  }
}

async function workflowAction(
  permission:
    | "knowledge.submit_review"
    | "knowledge.approve"
    | "knowledge.publish"
    | "knowledge.archive",
  runner: (
    actor: Awaited<ReturnType<typeof requirePagePermission>>["actor"],
    id: string,
    note: { note: string },
  ) => Promise<{ id: string }>,
  notice: string,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission(permission);
    const id = readString(formData, "articleId");
    const updated = await runner(actor, id, { note: readString(formData, "note") });
    redirect(`/knowledge/${updated.id}?notice=${notice}`);
  } catch (error) {
    return toActionState(error);
  }
}

export async function submitKnowledgeArticleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return workflowAction(
    "knowledge.submit_review",
    submitKnowledgeArticle,
    "knowledge-submitted",
    formData,
  );
}

export async function approveKnowledgeArticleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return workflowAction("knowledge.approve", approveKnowledgeArticle, "knowledge-approved", formData);
}

export async function rejectKnowledgeArticleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return workflowAction("knowledge.approve", rejectKnowledgeArticle, "knowledge-rejected", formData);
}

export async function publishKnowledgeArticleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return workflowAction("knowledge.publish", publishKnowledgeArticle, "knowledge-published", formData);
}

export async function archiveKnowledgeArticleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return workflowAction("knowledge.archive", archiveKnowledgeArticle, "knowledge-archived", formData);
}

export async function restoreKnowledgeArticleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return workflowAction("knowledge.archive", restoreKnowledgeArticle, "knowledge-restored", formData);
}

export async function knowledgeFeedbackAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("knowledge.feedback");
    const id = readString(formData, "articleId");
    await submitKnowledgeArticleFeedback(actor, id, {
      helpful: readString(formData, "helpful") === "true",
      comment: readString(formData, "comment"),
    });
    redirect(`/knowledge/${id}?notice=knowledge-feedback`);
  } catch (error) {
    return toActionState(error);
  }
}

export async function uploadKnowledgeAttachmentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("knowledge.update");
    const id = readString(formData, "articleId");
    const file = formData.get("file");
    if (!(file instanceof File)) {
      const { AppError } = await import("@/server/errors");
      throw new AppError("Choose a file to upload.");
    }
    await uploadKnowledgeAttachment(actor, id, file);
    redirect(`/knowledge/${id}?notice=knowledge-attachment`);
  } catch (error) {
    return toActionState(error);
  }
}

export async function deleteKnowledgeAttachmentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("knowledge.update");
    const articleId = readString(formData, "articleId");
    const attachmentId = readString(formData, "attachmentId");
    await deleteKnowledgeAttachment(actor, attachmentId);
    redirect(`/knowledge/${articleId}?notice=knowledge-attachment-removed`);
  } catch (error) {
    return toActionState(error);
  }
}
