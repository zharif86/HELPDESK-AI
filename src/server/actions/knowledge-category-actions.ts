"use server";

import { redirect } from "next/navigation";
import { toActionState, type ActionState } from "@/server/actions/state";
import { requirePagePermission } from "@/server/auth/current-user";
import { readChecked, readString } from "@/server/forms";
import {
  createKnowledgeCategory,
  updateKnowledgeCategory,
} from "@/server/services/knowledge-category-service";
import { createKnowledgeTag } from "@/server/services/knowledge-tag-service";

export async function createKnowledgeCategoryAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("knowledge.categories.manage");
    await createKnowledgeCategory(actor, {
      code: readString(formData, "code"),
      name: readString(formData, "name"),
      description: readString(formData, "description"),
      parentId: readString(formData, "parentId"),
      isActive: readChecked(formData, "isActive"),
      sortOrder: Number(readString(formData, "sortOrder") || "0"),
    });
    redirect("/knowledge/categories?notice=knowledge-category-created");
  } catch (error) {
    return toActionState(error);
  }
}

export async function updateKnowledgeCategoryAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("knowledge.categories.manage");
    const id = readString(formData, "categoryId");
    await updateKnowledgeCategory(actor, id, {
      name: readString(formData, "name"),
      description: readString(formData, "description"),
      parentId: readString(formData, "parentId"),
      isActive: readChecked(formData, "isActive"),
      sortOrder: Number(readString(formData, "sortOrder") || "0"),
    });
    redirect("/knowledge/categories?notice=knowledge-category-updated");
  } catch (error) {
    return toActionState(error);
  }
}

export async function createKnowledgeTagAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const { actor } = await requirePagePermission("knowledge.categories.manage");
    await createKnowledgeTag(actor, { name: readString(formData, "name") });
    redirect("/knowledge/tags?notice=knowledge-tag-created");
  } catch (error) {
    return toActionState(error);
  }
}
