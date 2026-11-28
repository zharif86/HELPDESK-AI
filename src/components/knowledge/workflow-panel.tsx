"use client";

import { useActionState } from "react";
import { Alert, SubmitButton, inputClass, secondaryButtonClass } from "@/components/admin/controls";
import {
  approveKnowledgeArticleAction,
  archiveKnowledgeArticleAction,
  knowledgeFeedbackAction,
  publishKnowledgeArticleAction,
  rejectKnowledgeArticleAction,
  restoreKnowledgeArticleAction,
  submitKnowledgeArticleAction,
} from "@/server/actions/knowledge-article-actions";
import { idleState } from "@/server/actions/state";

export function KnowledgeWorkflowPanel({
  articleId,
  status,
  canSubmit,
  canApprove,
  canPublish,
  canArchive,
}: {
  articleId: string;
  status: string;
  canSubmit: boolean;
  canApprove: boolean;
  canPublish: boolean;
  canArchive: boolean;
}) {
  const actions = [
    {
      key: "submit",
      label: "Submit for review",
      show: canSubmit && status === "DRAFT",
      action: submitKnowledgeArticleAction,
      pending: "Submitting…",
    },
    {
      key: "approve",
      label: "Approve",
      show: canApprove && status === "IN_REVIEW",
      action: approveKnowledgeArticleAction,
      pending: "Approving…",
    },
    {
      key: "reject",
      label: "Reject to draft",
      show: canApprove && status === "IN_REVIEW",
      action: rejectKnowledgeArticleAction,
      pending: "Rejecting…",
    },
    {
      key: "publish",
      label: "Publish",
      show: canPublish && status === "APPROVED",
      action: publishKnowledgeArticleAction,
      pending: "Publishing…",
    },
    {
      key: "archive",
      label: "Archive",
      show: canArchive && (status === "PUBLISHED" || status === "DRAFT"),
      action: archiveKnowledgeArticleAction,
      pending: "Archiving…",
    },
    {
      key: "restore",
      label: "Restore to draft",
      show: canArchive && status === "ARCHIVED",
      action: restoreKnowledgeArticleAction,
      pending: "Restoring…",
    },
  ].filter((item) => item.show);

  if (actions.length === 0) return null;

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold text-slate-900">Workflow</h2>
      {actions.map((item) => (
        <WorkflowForm key={item.key} articleId={articleId} item={item} />
      ))}
    </div>
  );
}

function WorkflowForm({
  articleId,
  item,
}: {
  articleId: string;
  item: {
    label: string;
    action: typeof submitKnowledgeArticleAction;
    pending: string;
  };
}) {
  const [state, formAction] = useActionState(item.action, idleState);
  return (
    <form action={formAction} className="space-y-2 rounded-md border border-slate-200 p-3">
      <input type="hidden" name="articleId" value={articleId} />
      {state.status === "error" && state.message ? <Alert tone="error">{state.message}</Alert> : null}
      <label className="block text-xs font-medium text-slate-600" htmlFor={`note-${item.label}`}>
        Note (optional)
      </label>
      <input id={`note-${item.label}`} name="note" className={inputClass} placeholder="Reviewer note" />
      <SubmitButton label={item.label} pendingLabel={item.pending} />
    </form>
  );
}

export function KnowledgeFeedbackForm({ articleId }: { articleId: string }) {
  const [state, formAction] = useActionState(knowledgeFeedbackAction, idleState);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="articleId" value={articleId} />
      {state.status === "error" && state.message ? <Alert tone="error">{state.message}</Alert> : null}
      <p className="text-sm font-medium text-slate-800">Was this article helpful?</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="helpful" value="true" className={secondaryButtonClass}>
          Helpful
        </button>
        <button type="submit" name="helpful" value="false" className={secondaryButtonClass}>
          Not helpful
        </button>
      </div>
      <textarea name="comment" rows={2} className={inputClass} placeholder="Optional comment" />
    </form>
  );
}
