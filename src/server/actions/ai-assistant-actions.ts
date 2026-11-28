"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/server/auth/current-user";
import { toActionState, type ActionState } from "@/server/actions/state";
import {
  createAiConversation,
  deleteAiConversation,
  renameAiConversation,
  sendAiConversationMessage,
  submitAiMessageFeedback,
} from "@/server/services/ai-conversation-service";

export async function createAiConversationAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("ai.use");
    const prompt = String(formData.get("prompt") ?? "").trim();
    const created = await createAiConversation(actor, {});
    if (prompt) {
      try {
        await sendAiConversationMessage(actor, created.id, { content: prompt });
      } catch {
        // Failed assistant reply is persisted by the service; still open the thread.
      }
    }
    redirect(`/ai-assistant/${created.id}`);
  } catch (error) {
    return toActionState(error);
  }
}

export async function sendAiMessageAction(
  conversationId: string,
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("ai.use");
    await sendAiConversationMessage(actor, conversationId, {
      content: String(formData.get("content") ?? ""),
    });
    revalidatePath(`/ai-assistant/${conversationId}`);
    revalidatePath("/ai-assistant");
    return { status: "idle" };
  } catch (error) {
    return toActionState(error);
  }
}

export async function renameAiConversationAction(
  conversationId: string,
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("ai.use");
    await renameAiConversation(actor, conversationId, {
      title: String(formData.get("title") ?? ""),
    });
    revalidatePath(`/ai-assistant/${conversationId}`);
    revalidatePath("/ai-assistant");
    return { status: "idle" };
  } catch (error) {
    return toActionState(error);
  }
}

export async function deleteAiConversationAction(
  conversationId: string,
  _state: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("ai.use");
    await deleteAiConversation(actor, conversationId);
    redirect("/ai-assistant?notice=conversation-deleted");
  } catch (error) {
    return toActionState(error);
  }
}

export async function submitAiFeedbackAction(
  messageId: string,
  conversationId: string,
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("ai.use");
    const helpfulRaw = String(formData.get("helpful") ?? "");
    await submitAiMessageFeedback(actor, messageId, {
      helpful: helpfulRaw === "true",
      comment: String(formData.get("comment") ?? ""),
    });
    revalidatePath(`/ai-assistant/${conversationId}`);
    return { status: "idle" };
  } catch (error) {
    return toActionState(error);
  }
}
