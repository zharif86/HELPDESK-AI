"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/admin/controls";
import { buttonClass, inputClass, secondaryButtonClass } from "@/components/admin/styles";
import { PendingButton } from "@/components/ai/pending-button";
import { AI_ASSISTANT_SUGGESTIONS } from "@/lib/ai-assistant";
import { idleState } from "@/server/actions/state";
import { TicketDraftPanel } from "@/components/ai/ticket-draft-panel";
import {
  createAiConversationAction,
  deleteAiConversationAction,
  renameAiConversationAction,
  sendAiMessageAction,
  submitAiFeedbackAction,
} from "@/server/actions/ai-assistant-actions";

type SourceRef = {
  articleId?: string;
  number: string;
  title: string;
  excerpt?: string;
};

type Message = {
  id: string;
  role: "USER" | "ASSISTANT";
  content: string;
  status: "COMPLETE" | "FAILED";
  createdAt: string | Date;
  sourceRefs?: SourceRef[];
  feedback?: { helpful: boolean; comment: string | null } | null;
};

type ConversationSummary = {
  id: string;
  title: string;
  updatedAt: string | Date;
};

type RuntimeStatus = {
  enabled: boolean;
  chatProviderLabel: string;
  chatModel: string;
};

function formatTime(value: string | Date) {
  const date = typeof value === "string" ? new Date(value) : value;
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function AssistantWorkspace({
  status,
  conversations,
  active,
  canCreateTicket = false,
}: {
  status: RuntimeStatus;
  conversations: ConversationSummary[];
  active: null | {
    id: string;
    title: string;
    messages: Message[];
  };
  canCreateTicket?: boolean;
}) {
  const [createState, createAction] = useActionState(createAiConversationAction, idleState);
  const [sendState, sendAction, sendPending] = useActionState(
    sendAiMessageAction.bind(null, active?.id ?? ""),
    idleState,
  );
  const [renameState, renameAction] = useActionState(
    renameAiConversationAction.bind(null, active?.id ?? ""),
    idleState,
  );
  const [deleteState, deleteAction] = useActionState(
    deleteAiConversationAction.bind(null, active?.id ?? ""),
    idleState,
  );
  const [draft, setDraft] = useState("");
  const [seenMessageCount, setSeenMessageCount] = useState(active?.messages.length ?? 0);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const messageCount = active?.messages.length ?? 0;
  if (seenMessageCount !== messageCount) {
    setSeenMessageCount(messageCount);
    setDraft("");
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [active?.id, messageCount, sendPending]);

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 p-3">
          <form action={createAction}>
            <PendingButton className={`${buttonClass} w-full`} pendingLabel="Starting…">
              New conversation
            </PendingButton>
          </form>
          {createState.status === "error" ? (
            <div className="mt-2">
              <Alert tone="error">{createState.message}</Alert>
            </div>
          ) : null}
        </div>
        <ul className="max-h-[70vh] space-y-1 overflow-y-auto p-2">
          {conversations.length === 0 ? (
            <li className="px-2 py-6 text-center text-sm text-slate-500">No conversations yet.</li>
          ) : (
            conversations.map((item) => {
              const selected = active?.id === item.id;
              return (
                <li key={item.id}>
                  <Link
                    href={`/ai-assistant/${item.id}`}
                    className={`block rounded-md px-3 py-2 ${
                      selected ? "bg-slate-100 text-slate-900" : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <p className="truncate text-sm font-medium">{item.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{formatTime(item.updatedAt)}</p>
                  </Link>
                </li>
              );
            })
          )}
        </ul>
      </aside>

      <section className="flex min-h-[70vh] flex-col rounded-lg border border-slate-200 bg-white">
        {!active ? (
          <div className="flex flex-1 flex-col p-5">
            {!status.enabled ? (
              <div className="m-auto max-w-lg text-center">
                <h2 className="text-lg font-semibold text-slate-900">AI Assistant unavailable</h2>
                <p className="mt-2 text-sm text-slate-600">
                  The assistant is disabled. A system administrator must enable AI configuration
                  before conversations can generate answers. Knowledge Base articles remain available
                  separately.
                </p>
              </div>
            ) : (
              <>
                <h2 className="text-lg font-semibold text-slate-900">Start troubleshooting</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Describe an ICT issue in Bahasa Melayu or English. Suggested questions:
                </p>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {AI_ASSISTANT_SUGGESTIONS.map((prompt) => (
                    <form key={prompt} action={createAction}>
                      <input type="hidden" name="prompt" value={prompt} />
                      <PendingButton
                        className="w-full rounded-md border border-slate-200 px-3 py-3 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                        pendingLabel="Starting…"
                      >
                        {prompt}
                      </PendingButton>
                    </form>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : null}

        {active ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{active.title}</h2>
                <p className="text-xs text-slate-500">
                  Provider: {status.chatProviderLabel}
                  {status.chatModel ? ` · ${status.chatModel}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <form action={renameAction} className="flex gap-2">
                  <input
                    name="title"
                    defaultValue={active.title}
                    className={`${inputClass} mt-0 max-w-[220px]`}
                    aria-label="Conversation title"
                    maxLength={120}
                  />
                  <PendingButton className={secondaryButtonClass} pendingLabel="Saving…">
                    Rename
                  </PendingButton>
                </form>
                <form
                  action={deleteAction}
                  onSubmit={(event) => {
                    if (!window.confirm("Delete this conversation?")) event.preventDefault();
                  }}
                >
                  <PendingButton className={secondaryButtonClass} pendingLabel="Deleting…">
                    Delete
                  </PendingButton>
                </form>
              </div>
            </div>
            {(renameState.status === "error" || deleteState.status === "error") && (
              <div className="m-4">
                <Alert tone="error">{renameState.message || deleteState.message}</Alert>
              </div>
            )}

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {active.messages.length === 0 ? (
                <p className="text-sm text-slate-500">Send a message to begin.</p>
              ) : (
                active.messages.map((message) => (
                  <MessageBubble key={message.id} message={message} conversationId={active.id} />
                ))
              )}
              {sendPending ? (
                <p className="text-sm text-slate-500" aria-live="polite">
                  Thinking…
                </p>
              ) : null}
              <div ref={bottomRef} />
            </div>

            {active.messages.length > 0 ? (
              <div className="border-t border-slate-200 p-4">
                <TicketDraftPanel
                  conversationId={active.id}
                  canCreateTicket={canCreateTicket}
                />
              </div>
            ) : null}

            {status.enabled ? (
              <div className="border-t border-slate-200 p-4">
                {sendState.status === "error" ? (
                  <div className="mb-3">
                    <Alert tone="error">{sendState.message}</Alert>
                  </div>
                ) : null}
                <form action={sendAction} className="space-y-3">
                  <label className="block text-sm font-medium text-slate-700" htmlFor="assistant-input">
                    Your message
                  </label>
                  <textarea
                    id="assistant-input"
                    name="content"
                    rows={3}
                    required
                    maxLength={4000}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    className={inputClass}
                    placeholder="Describe the ICT problem…"
                    disabled={sendPending}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-500">Bahasa Melayu and English are supported.</p>
                    <PendingButton className={buttonClass} pendingLabel="Sending…">
                      Send
                    </PendingButton>
                  </div>
                </form>
                <div className="mt-3 flex flex-wrap gap-2">
                  {AI_ASSISTANT_SUGGESTIONS.slice(0, 4).map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                      onClick={() => setDraft(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}

function MessageBubble({
  message,
  conversationId,
}: {
  message: Message;
  conversationId: string;
}) {
  const isUser = message.role === "USER";
  const [feedbackState, feedbackAction] = useActionState(
    submitAiFeedbackAction.bind(null, message.id, conversationId),
    idleState,
  );

  return (
    <article
      className={`max-w-[90%] rounded-lg px-3 py-2 text-sm ${
        isUser
          ? "ml-auto bg-[#0b1f3a] text-white"
          : message.status === "FAILED"
            ? "border border-red-200 bg-red-50 text-red-900"
            : "border border-slate-200 bg-slate-50 text-slate-800"
      }`}
    >
      <p className="whitespace-pre-wrap">{message.content}</p>
      <p className={`mt-2 text-[11px] ${isUser ? "text-slate-300" : "text-slate-500"}`}>
        {formatTime(message.createdAt)}
        {message.status === "FAILED" ? " · Failed" : ""}
      </p>

      {!isUser && message.status === "COMPLETE" && (message.sourceRefs?.length ?? 0) > 0 ? (
        <div className="mt-3 space-y-2 border-t border-slate-200 pt-2">
          <p className="text-xs font-medium text-slate-600">Knowledge Base references</p>
          {message.sourceRefs!.map((source) => (
            <div key={`${source.number}-${source.articleId ?? source.title}`} className="text-xs">
              {source.articleId ? (
                <Link
                  href={`/knowledge/${source.articleId}`}
                  className="font-medium text-blue-800 hover:underline"
                >
                  {source.number} — {source.title}
                </Link>
              ) : (
                <span className="font-medium">
                  {source.number} — {source.title}
                </span>
              )}
              {source.excerpt ? <p className="mt-0.5 text-slate-600">{source.excerpt}</p> : null}
            </div>
          ))}
        </div>
      ) : null}

      {!isUser && message.status === "COMPLETE" ? (
        <div className="mt-3 border-t border-slate-200 pt-2">
          <p className="text-xs font-medium text-slate-600">Was this helpful?</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <form action={feedbackAction}>
              <input type="hidden" name="comment" value="" />
              <input type="hidden" name="helpful" value="true" />
              <PendingButton
                className={`${secondaryButtonClass} px-2 py-1 text-xs ${
                  message.feedback?.helpful === true ? "border-emerald-300 bg-emerald-50" : ""
                }`}
                pendingLabel="Saving…"
              >
                Helpful
              </PendingButton>
            </form>
            <form action={feedbackAction}>
              <input type="hidden" name="comment" value="" />
              <input type="hidden" name="helpful" value="false" />
              <PendingButton
                className={`${secondaryButtonClass} px-2 py-1 text-xs ${
                  message.feedback?.helpful === false ? "border-amber-300 bg-amber-50" : ""
                }`}
                pendingLabel="Saving…"
              >
                Not helpful
              </PendingButton>
            </form>
          </div>
          {feedbackState.status === "error" ? (
            <div className="mt-2">
              <Alert tone="error">{feedbackState.message}</Alert>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
