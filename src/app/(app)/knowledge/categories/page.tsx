import Link from "next/link";
import { EmptyState, Flash, PageHeader, Panel } from "@/components/admin/page";
import { KnowledgeCategoryForm } from "@/components/knowledge/category-form";
import { firstParam } from "@/lib/query";
import { requirePagePermission } from "@/server/auth/current-user";
import { listKnowledgeCategories } from "@/server/services/knowledge-category-service";

export default async function KnowledgeCategoriesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { actor } = await requirePagePermission("knowledge.categories.manage");
  const params = await searchParams;
  const categories = await listKnowledgeCategories(actor);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        title="Knowledge categories"
        description="Organise articles by IT topic. Only administrators and IT managers can manage categories."
      />
      <Flash notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel>
          {categories.length === 0 ? (
            <EmptyState>No categories yet.</EmptyState>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {categories.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="font-medium text-slate-900">
                      {item.name}{" "}
                      <span className="text-xs font-normal text-slate-500">{item.code}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      {item.isActive ? "Active" : "Inactive"} · {item._count.articles} articles
                      {item.parent ? ` · Parent: ${item.parent.name}` : ""}
                    </p>
                  </div>
                  <Link href={`/knowledge/categories/${item.id}`} className="text-[#0b1f3a] hover:underline">
                    Edit
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel>
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Add category</h2>
          <KnowledgeCategoryForm
            mode="create"
            parents={categories.map((item) => ({ id: item.id, name: item.name, code: item.code }))}
          />
        </Panel>
      </div>
    </div>
  );
}
