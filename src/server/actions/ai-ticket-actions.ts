"use server";

import { revalidatePath } from "next/cache";
import { assertPermission } from "@/server/access/guards";
import { requirePagePermission } from "@/server/auth/current-user";
import { toActionState, type ActionState } from "@/server/actions/state";
import {
  confirmAiTicketSubmission,
  prepareAiTicketDraft,
} from "@/server/services/ai-ticket-service";

export type AiTicketDraftState = ActionState & {
  draft?: Awaited<ReturnType<typeof prepareAiTicketDraft>>;
  result?: Awaited<ReturnType<typeof confirmAiTicketSubmission>>;
};

export async function prepareAiTicketDraftAction(
  _state: AiTicketDraftState,
  formData: FormData,
): Promise<AiTicketDraftState> {
  try {
    const { actor } = await requirePagePermission("ai.use");
    assertPermission(actor, "tickets.create");
    const draft = await prepareAiTicketDraft(actor, {
      conversationId: String(formData.get("conversationId") ?? ""),
    });
    return { status: "idle", draft };
  } catch (error) {
    return toActionState(error);
  }
}

export async function confirmAiTicketAction(
  _state: AiTicketDraftState,
  formData: FormData,
): Promise<AiTicketDraftState> {
  try {
    const { actor } = await requirePagePermission("ai.use");
    assertPermission(actor, "tickets.create");
    const conversationId = String(formData.get("conversationId") ?? "");
    const result = await confirmAiTicketSubmission(actor, {
      submissionId: String(formData.get("submissionId") ?? ""),
      idempotencyKey: String(formData.get("idempotencyKey") ?? ""),
      title: String(formData.get("title") ?? ""),
      description: String(formData.get("description") ?? ""),
      categoryId: String(formData.get("categoryId") ?? ""),
      subcategoryId: String(formData.get("subcategoryId") ?? ""),
      impact: String(formData.get("impact") ?? "MEDIUM"),
      urgency: String(formData.get("urgency") ?? "MEDIUM"),
      affectedEquipment: String(formData.get("affectedEquipment") ?? ""),
      assetTag: String(formData.get("assetTag") ?? ""),
      incidentLocationId: String(formData.get("incidentLocationId") ?? ""),
      contactName: String(formData.get("contactName") ?? ""),
      contactEmail: String(formData.get("contactEmail") ?? ""),
      contactPhone: String(formData.get("contactPhone") ?? ""),
      confirm: String(formData.get("confirm") ?? ""),
    });
    revalidatePath("/ai-assistant");
    if (conversationId) revalidatePath(`/ai-assistant/${conversationId}`);
    revalidatePath(`/tickets/${result.ticketId}`);
    return { status: "idle", result };
  } catch (error) {
    return toActionState(error);
  }
}
