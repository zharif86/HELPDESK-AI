"use client";

import { useActionState } from "react";
import { Alert, SubmitButton, inputClass } from "@/components/admin/controls";
import {
  createKnowledgeCategoryAction,
  createKnowledgeTagAction,
  updateKnowledgeCategoryAction,
} from "@/server/actions/knowledge-category-actions";
import { idleState } from "@/server/actions/state";

type Category = { id: string; name: string; code: string };

export function KnowledgeCategoryForm({
  mode,
  parents,
  initial,
}: {
  mode: "create" | "edit";
  parents: Category[];
  initial?: {
    id: string;
    code: string;
    name: string;
    description: string | null;
    parentId: string | null;
    isActive: boolean;
    sortOrder: number;
  };
}) {
  const action = mode === "create" ? createKnowledgeCategoryAction : updateKnowledgeCategoryAction;
  const [state, formAction] = useActionState(action, idleState);
  const field = (name: string) => state.fieldErrors?.[name]?.[0];

  return (
    <form action={formAction} className="space-y-4">
      {mode === "edit" && initial ? <input type="hidden" name="categoryId" value={initial.id} /> : null}
      {state.status === "error" && state.message ? <Alert tone="error">{state.message}</Alert> : null}
      {mode === "create" ? (
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="code">
            Code
          </label>
          <input id="code" name="code" required className={inputClass} placeholder="PROJECTOR" />
          {field("code") ? <p className="mt-1 text-xs text-red-700">{field("code")}</p> : null}
        </div>
      ) : (
        <p className="text-sm text-slate-600">
          Code: <span className="font-medium text-slate-900">{initial?.code}</span>
        </p>
      )}
      <div>
        <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="name">
          Name
        </label>
        <input id="name" name="name" required defaultValue={initial?.name ?? ""} className={inputClass} />
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="description">
          Description
        </label>
        <textarea id="description" name="description" rows={3} defaultValue={initial?.description ?? ""} className={inputClass} />
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="parentId">
          Parent category
        </label>
        <select id="parentId" name="parentId" defaultValue={initial?.parentId ?? ""} className={inputClass}>
          <option value="">None</option>
          {parents
            .filter((item) => item.id !== initial?.id)
            .map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
        </select>
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="sortOrder">
          Sort order
        </label>
        <input
          id="sortOrder"
          name="sortOrder"
          type="number"
          min={0}
          defaultValue={initial?.sortOrder ?? 0}
          className={inputClass}
        />
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" name="isActive" defaultChecked={initial?.isActive ?? true} />
        Active
      </label>
      <SubmitButton label={mode === "create" ? "Create category" : "Save category"} />
    </form>
  );
}

export function KnowledgeTagForm() {
  const [state, formAction] = useActionState(createKnowledgeTagAction, idleState);
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3">
      {state.status === "error" && state.message ? <Alert tone="error">{state.message}</Alert> : null}
      <div className="min-w-[220px] flex-1">
        <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="name">
          New tag
        </label>
        <input id="name" name="name" required className={inputClass} placeholder="Display name" />
      </div>
      <SubmitButton label="Add tag" />
    </form>
  );
}
