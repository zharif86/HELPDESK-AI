import { notFound } from "next/navigation";
import { Flash, PageHeader, Panel } from "@/components/admin/page";
import { KnowledgeArticleForm } from "@/components/knowledge/article-form";
import { updateKnowledgeArticleAction } from "@/server/actions/knowledge-article-actions";
import { requirePagePermission } from "@/server/auth/current-user";
import { getKnowledgeArticle } from "@/server/services/knowledge-article-service";
import { listKnowledgeCategories } from "@/server/services/knowledge-category-service";
import { AppError, ForbiddenError } from "@/server/errors";

export default async function EditKnowledgeArticlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { actor } = await requirePagePermission("knowledge.update");
  const { id } = await params;
  let article;
  try {
    article = await getKnowledgeArticle(actor, id);
  } catch (error) {
    if (error instanceof ForbiddenError) notFound();
    if (error instanceof AppError) notFound();
    throw error;
  }
  if (article.status === "PUBLISHED" || article.status === "ARCHIVED" || article.status === "IN_REVIEW") {
    notFound();
  }
  const categories = await listKnowledgeCategories(actor, { activeOnly: true });

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title={`Edit ${article.number}`}
        description="Saving creates a new version snapshot. Submit for review when the content is ready."
      />
      <Flash />
      <Panel>
        <KnowledgeArticleForm
          mode="edit"
          action={updateKnowledgeArticleAction}
          categories={categories.map((item) => ({ id: item.id, name: item.name, code: item.code }))}
          initial={{
            id: article.id,
            title: article.title,
            categoryId: article.categoryId,
            problemDescription: article.problemDescription,
            symptoms: article.symptoms,
            possibleCauses: article.possibleCauses,
            prerequisites: article.prerequisites,
            solutionSteps: article.solutionSteps,
            warnings: article.warnings,
            escalationConditions: article.escalationConditions,
            keywords: article.keywords,
            locale: article.locale,
            tagNames: article.tags.map((row) => row.tag.name).join(", "),
          }}
        />
      </Panel>
    </div>
  );
}
