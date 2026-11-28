import { Flash, PageHeader } from "@/components/admin/page";
import { AssistantWorkspace } from "@/components/ai/assistant-chat";
import { firstParam } from "@/lib/query";
import { requirePagePermission } from "@/server/auth/current-user";
import { getAiRuntimeStatus } from "@/server/services/ai-configuration-service";
import { listAiConversations } from "@/server/services/ai-conversation-service";

export default async function AiAssistantPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { actor, user } = await requirePagePermission("ai.use");
  const params = await searchParams;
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
      <Flash notice={firstParam(params.notice)} error={firstParam(params.error)} />
      <AssistantWorkspace
        status={status}
        conversations={listed.items}
        active={null}
        canCreateTicket={user.permissions.includes("tickets.create")}
      />
    </div>
  );
}
