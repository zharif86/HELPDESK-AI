"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Alert } from "@/components/admin/controls";
import { buttonClass, inputClass, secondaryButtonClass } from "@/components/admin/styles";
import { PendingButton } from "@/components/ai/pending-button";
import {
  confirmAiTicketAction,
  prepareAiTicketDraftAction,
  type AiTicketDraftState,
} from "@/server/actions/ai-ticket-actions";

const idleDraftState: AiTicketDraftState = { status: "idle" };

export function TicketDraftPanel({
  conversationId,
  canCreateTicket,
}: {
  conversationId: string;
  canCreateTicket: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [prepareState, prepareAction] = useActionState(prepareAiTicketDraftAction, idleDraftState);
  const [confirmState, confirmAction] = useActionState(confirmAiTicketAction, idleDraftState);

  if (!canCreateTicket) return null;

  const draft = confirmState.result ? undefined : prepareState.draft;
  const result = confirmState.result;

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Need further assistance?</h3>
          <p className="text-xs text-slate-600">
            If troubleshooting did not resolve the issue, prepare a Helpdesk ticket for review. A
            ticket is created only after you confirm.
          </p>
        </div>
        {!result ? (
          <form
            action={prepareAction}
            onSubmit={() => setOpen(true)}
          >
            <input type="hidden" name="conversationId" value={conversationId} />
            <PendingButton className={buttonClass} pendingLabel="Preparing…">
              Prepare ticket
            </PendingButton>
          </form>
        ) : null}
      </div>

      {prepareState.status === "error" ? (
        <div className="mt-3">
          <Alert tone="error">{prepareState.message}</Alert>
        </div>
      ) : null}

      {result ? (
        <div className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          <p className="font-medium">
            {result.duplicate ? "Ticket already created" : "Ticket submitted"}: {result.ticketNumber}
          </p>
          <p className="mt-1">{result.title}</p>
          <p className="mt-1 text-xs">Status: {result.status}</p>
          <Link
            href={`/tickets/${result.ticketId}`}
            className="mt-3 inline-block font-medium text-blue-800 hover:underline"
          >
            Open ticket {result.ticketNumber}
          </Link>
        </div>
      ) : null}

      {(open || draft) && draft && !result ? (
        <div className="mt-4 space-y-3 rounded-md border border-slate-200 bg-white p-3">
          <p className="text-xs text-slate-600">{draft.notice}</p>
          <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-md bg-slate-50 p-2 text-xs text-slate-700">
            {draft.troubleshootingSummary}
          </pre>
          <form action={confirmAction} className="space-y-3">
            <input type="hidden" name="conversationId" value={conversationId} />
            <input type="hidden" name="submissionId" value={draft.submissionId} />
            <input type="hidden" name="idempotencyKey" value={draft.idempotencyKey} />
            <input type="hidden" name="confirm" value="yes" />

            <label className="block text-sm font-medium text-slate-700">
              Title
              <input
                name="title"
                required
                maxLength={160}
                defaultValue={draft.draft.title}
                className={inputClass}
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Description
              <textarea
                name="description"
                required
                rows={8}
                maxLength={8000}
                defaultValue={draft.draft.description}
                className={inputClass}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium text-slate-700">
                Category
                <select
                  name="categoryId"
                  required
                  defaultValue={draft.draft.categoryId}
                  className={inputClass}
                >
                  {draft.categories
                    .filter((category) => !category.parentId)
                    .map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.code} — {category.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Subcategory (optional)
                <select
                  name="subcategoryId"
                  defaultValue={draft.draft.subcategoryId ?? ""}
                  className={inputClass}
                >
                  <option value="">None</option>
                  {draft.categories
                    .filter((category) => category.parentId)
                    .map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.code} — {category.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Impact
                <select name="impact" defaultValue={draft.draft.impact} className={inputClass}>
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="LOW">Low</option>
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Urgency
                <select name="urgency" defaultValue={draft.draft.urgency} className={inputClass}>
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="LOW">Low</option>
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Affected equipment
                <input
                  name="affectedEquipment"
                  maxLength={200}
                  defaultValue={draft.draft.affectedEquipment ?? ""}
                  className={inputClass}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Asset tag
                <input
                  name="assetTag"
                  maxLength={80}
                  defaultValue={draft.draft.assetTag ?? ""}
                  className={inputClass}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
                Incident location
                <select
                  name="incidentLocationId"
                  defaultValue={draft.draft.incidentLocationId ?? ""}
                  className={inputClass}
                >
                  <option value="">Not specified</option>
                  {draft.locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.code} — {location.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="text-xs text-slate-600">
              Suggested priority from impact/urgency matrix: {draft.draft.suggestedPriority}. Final
              priority is calculated by the Helpdesk service when the ticket is created.
            </p>
            {confirmState.status === "error" ? (
              <Alert tone="error">{confirmState.message}</Alert>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <PendingButton className={buttonClass} pendingLabel="Submitting…">
                Confirm and Submit Ticket
              </PendingButton>
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => setOpen(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
