"use client";

import { useActionState } from "react";
import { Alert, SubmitButton, inputClass } from "@/components/admin/controls";
import { KNOWLEDGE_LOCALES } from "@/lib/knowledge";
import { idleState, type ActionState } from "@/server/actions/state";

type Category = { id: string; name: string; code: string };

export function KnowledgeArticleForm({
  action,
  categories,
  initial,
  mode,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  categories: Category[];
  mode: "create" | "edit";
  initial?: {
    id?: string;
    title?: string;
    categoryId?: string;
    problemDescription?: string;
    symptoms?: string | null;
    possibleCauses?: string | null;
    prerequisites?: string | null;
    solutionSteps?: string;
    warnings?: string | null;
    escalationConditions?: string | null;
    keywords?: string | null;
    locale?: string;
    tagNames?: string;
  };
}) {
  const [state, formAction] = useActionState(action, idleState);
  const field = (name: string) => state.fieldErrors?.[name]?.[0];

  return (
    <form action={formAction} className="space-y-6" encType={undefined}>
      {mode === "edit" && initial?.id ? <input type="hidden" name="articleId" value={initial.id} /> : null}
      {state.status === "error" && state.message ? <Alert tone="error">{state.message}</Alert> : null}

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Article</h2>
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="title">
            Title
          </label>
          <input
            id="title"
            name="title"
            required
            defaultValue={initial?.title ?? ""}
            className={inputClass}
            placeholder="Clear title for the IT issue"
          />
          {field("title") ? <p className="mt-1 text-xs text-red-700">{field("title")}</p> : null}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="categoryId">
              Category
            </label>
            <select
              id="categoryId"
              name="categoryId"
              required
              defaultValue={initial?.categoryId ?? ""}
              className={inputClass}
            >
              <option value="">Select category</option>
              {categories.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            {field("categoryId") ? <p className="mt-1 text-xs text-red-700">{field("categoryId")}</p> : null}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="locale">
              Language
            </label>
            <select id="locale" name="locale" defaultValue={initial?.locale ?? "BOTH"} className={inputClass}>
              {KNOWLEDGE_LOCALES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="tagNames">
            Tags
          </label>
          <input
            id="tagNames"
            name="tagNames"
            defaultValue={initial?.tagNames ?? ""}
            className={inputClass}
            placeholder="wifi, laptop, outlook (comma separated)"
          />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Problem and diagnosis</h2>
        <Field
          id="problemDescription"
          label="Problem description"
          defaultValue={initial?.problemDescription}
          rows={4}
          required
          error={field("problemDescription")}
        />
        <Field id="symptoms" label="Symptoms" defaultValue={initial?.symptoms ?? ""} rows={3} error={field("symptoms")} />
        <Field
          id="possibleCauses"
          label="Possible causes"
          defaultValue={initial?.possibleCauses ?? ""}
          rows={3}
          error={field("possibleCauses")}
        />
        <Field
          id="prerequisites"
          label="Prerequisites"
          defaultValue={initial?.prerequisites ?? ""}
          rows={2}
          error={field("prerequisites")}
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Resolution</h2>
        <Field
          id="solutionSteps"
          label="Step-by-step solution"
          defaultValue={initial?.solutionSteps}
          rows={8}
          required
          error={field("solutionSteps")}
        />
        <Field id="warnings" label="Warnings and precautions" defaultValue={initial?.warnings ?? ""} rows={3} error={field("warnings")} />
        <Field
          id="escalationConditions"
          label="Escalation conditions"
          defaultValue={initial?.escalationConditions ?? ""}
          rows={3}
          error={field("escalationConditions")}
        />
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="keywords">
            Keywords
          </label>
          <input id="keywords" name="keywords" defaultValue={initial?.keywords ?? ""} className={inputClass} />
        </div>
        {mode === "edit" ? (
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="changeSummary">
              Change summary
            </label>
            <input id="changeSummary" name="changeSummary" className={inputClass} placeholder="What changed in this version?" />
          </div>
        ) : null}
      </section>

      <SubmitButton label={mode === "create" ? "Create draft" : "Save changes"} />
    </form>
  );
}

function Field({
  id,
  label,
  defaultValue,
  rows,
  required,
  error,
}: {
  id: string;
  label: string;
  defaultValue?: string;
  rows: number;
  required?: boolean;
  error?: string;
}) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <textarea id={id} name={id} required={required} rows={rows} defaultValue={defaultValue} className={inputClass} />
      {error ? <p className="mt-1 text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
