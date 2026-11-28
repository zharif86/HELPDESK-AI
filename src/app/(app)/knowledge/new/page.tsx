import { Flash, PageHeader, Panel } from "@/components/admin/page";
import { KnowledgeArticleForm } from "@/components/knowledge/article-form";
import { createKnowledgeArticleAction } from "@/server/actions/knowledge-article-actions";
import { requirePagePermission } from "@/server/auth/current-user";
import { listKnowledgeCategories } from "@/server/services/knowledge-category-service";

export default async function NewKnowledgeArticlePage() {
  const { actor } = await requirePagePermission("knowledge.create");
  const categories = await listKnowledgeCategories(actor, { activeOnly: true });

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="New knowledge article"
        description="Create a draft. It will not appear in the public knowledge base until it is approved and published."
      />
      <Flash />
      <Panel>
        <KnowledgeArticleForm
          mode="create"
          action={createKnowledgeArticleAction}
          categories={categories.map((item) => ({ id: item.id, name: item.name, code: item.code }))}
        />
      </Panel>
    </div>
  );
}
