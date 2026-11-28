"use client";

import { useActionState } from "react";
import { Alert, SubmitButton, inputClass } from "@/components/admin/controls";
import {
  deleteKnowledgeAttachmentAction,
  uploadKnowledgeAttachmentAction,
} from "@/server/actions/knowledge-article-actions";
import { idleState } from "@/server/actions/state";

export function KnowledgeAttachmentUploadForm({ articleId }: { articleId: string }) {
  const [state, formAction] = useActionState(uploadKnowledgeAttachmentAction, idleState);
  return (
    <form action={formAction} className="space-y-3" encType="multipart/form-data">
      <input type="hidden" name="articleId" value={articleId} />
      {state.status === "error" && state.message ? <Alert tone="error">{state.message}</Alert> : null}
      <label className="block text-sm font-medium text-slate-700" htmlFor="file">
        Upload supporting file
      </label>
      <input id="file" name="file" type="file" required className={inputClass} accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.log" />
      <p className="text-xs text-slate-500">PNG, JPEG, WebP, PDF or text. Maximum 5 MB. Private authorised download only.</p>
      <SubmitButton label="Upload attachment" pendingLabel="Uploading…" />
    </form>
  );
}

export function KnowledgeAttachmentDeleteForm({
  articleId,
  attachmentId,
}: {
  articleId: string;
  attachmentId: string;
}) {
  const [state, formAction] = useActionState(deleteKnowledgeAttachmentAction, idleState);
  return (
    <form action={formAction}>
      <input type="hidden" name="articleId" value={articleId} />
      <input type="hidden" name="attachmentId" value={attachmentId} />
      {state.status === "error" && state.message ? <Alert tone="error">{state.message}</Alert> : null}
      <SubmitButton label="Remove" pendingLabel="Removing…" variant="danger" />
    </form>
  );
}
