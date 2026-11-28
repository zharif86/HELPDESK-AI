import { EmptyState, Flash, PageHeader, Panel } from "@/components/admin/page";
import { KnowledgeTagForm } from "@/components/knowledge/category-form";
import { firstParam } from "@/lib/query";
import { requirePagePermission } from "@/server/auth/current-user";
import { listKnowledgeTags } from "@/server/services/knowledge-tag-service";

export default async function KnowledgeTagsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { actor } = await requirePagePermission("knowledge.categories.manage");
  const params = await searchParams;
  const tags = await listKnowledgeTags(actor);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="Knowledge tags"
        description="Keywords used to organise and search articles. Managers can also add tags while editing an article."
      />
      <Flash notice={firstParam(params.notice)} error={firstParam(params.error)} />
      <Panel>
        <KnowledgeTagForm />
      </Panel>
      <Panel>
        {tags.length === 0 ? (
          <EmptyState>No tags yet.</EmptyState>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {tags.map((tag) => (
              <li key={tag.id} className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700">
                {tag.name} <span className="text-xs text-slate-500">({tag.slug})</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
