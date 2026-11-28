import { notFound } from "next/navigation";
import { Flash, PageHeader } from "@/components/admin/page";
import { AssistantWorkspace } from "@/components/ai/assistant-chat";
import { firstParam } from "@/lib/query";
import { AppError, ForbiddenError } from "@/server/errors";
import { requirePagePermission } from "@/server/auth/current-user";
import { getAiRuntimeStatus } from "@/server/services/ai-configuration-service";
import {
  getAiConversation,
  listAiConversations,
} from "@/server/services/ai-conversation-service";

export default async function AiAssistantConversationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { actor, user } = await requirePagePermission("ai.use");
  const { id } = await params;
  const query = await searchParams;

  let conversation;
  try {
    conversation = await getAiConversation(actor, id);
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof AppError) notFound();
    throw error;
  }

  const [status, listed] = await Promise.all([
    getAiRuntimeStatus(actor),
    listAiConversations(actor, { page: 1 }),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        title="AI IT Assistant"
        description="Guided ICT troubleshooting in Bahasa Melayu or English, grounded in published Knowledge Base articles when available."
      />
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />
      <AssistantWorkspace
        status={status}
        conversations={listed.items}
        canCreateTicket={user.permissions.includes("tickets.create")}
        active={{
          id: conversation.id,
          title: conversation.title,
          messages: conversation.messages.map((message) => ({
            ...message,
            createdAt: message.createdAt.toISOString(),
            sourceRefs: Array.isArray(message.sourceRefs)
              ? (message.sourceRefs as Array<{
                  articleId?: string;
                  number: string;
                  title: string;
                  excerpt?: string;
                }>)
              : [],
          })),
        }}
      />
    </div>
  );
}
