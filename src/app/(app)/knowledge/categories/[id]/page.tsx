import { notFound } from "next/navigation";
import { Flash, PageHeader, Panel } from "@/components/admin/page";
import { KnowledgeCategoryForm } from "@/components/knowledge/category-form";
import { requirePagePermission } from "@/server/auth/current-user";
import { listKnowledgeCategories } from "@/server/services/knowledge-category-service";
import { prisma } from "@/server/db";

export default async function EditKnowledgeCategoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { actor } = await requirePagePermission("knowledge.categories.manage");
  const { id } = await params;
  const category = await prisma.knowledgeCategory.findUnique({ where: { id } });
  if (!category) notFound();
  const categories = await listKnowledgeCategories(actor);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={`Edit ${category.name}`} description={`Code ${category.code}`} />
      <Flash />
      <Panel>
        <KnowledgeCategoryForm
          mode="edit"
          parents={categories.map((item) => ({ id: item.id, name: item.name, code: item.code }))}
          initial={{
            id: category.id,
            code: category.code,
            name: category.name,
            description: category.description,
            parentId: category.parentId,
            isActive: category.isActive,
            sortOrder: category.sortOrder,
          }}
        />
      </Panel>
    </div>
  );
}
