import Link from "next/link";
import { EmptyState, Flash, PageHeader, Panel } from "@/components/admin/page";
import { Pagination } from "@/components/admin/pagination";
import { inputClass } from "@/components/admin/styles";
import { KnowledgeStatusBadge } from "@/components/knowledge/badges";
import { KNOWLEDGE_LOCALES, KNOWLEDGE_STATUSES, knowledgeStatusLabel } from "@/lib/knowledge";
import { firstParam, hrefWith, pageParam } from "@/lib/query";
import { requireAnyPagePermission } from "@/server/auth/current-user";
import {
  listKnowledgeArticles,
  searchPublishedKnowledge,
} from "@/server/services/knowledge-article-service";
import { listKnowledgeCategories } from "@/server/services/knowledge-category-service";
import type { KnowledgeArticleStatus } from "@/generated/prisma/client";

export default async function KnowledgeArticlesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { actor, user } = await requireAnyPagePermission([
    "knowledge.read_published",
    "knowledge.read",
  ]);
  const params = await searchParams;
  const q = firstParam(params.q) ?? "";
  const status = (firstParam(params.status) ?? "") as KnowledgeArticleStatus | "";
  const categoryId = firstParam(params.categoryId) ?? "";
  const locale = firstParam(params.locale) ?? "";
  const page = pageParam(params.page);
  const canManage = user.permissions.includes("knowledge.read");
  const canCreate = user.permissions.includes("knowledge.create");

  const categories = await listKnowledgeCategories(actor, { activeOnly: true });
  const result = canManage
    ? await listKnowledgeArticles(actor, {
        q,
        status: status || undefined,
        categoryId: categoryId || undefined,
        page,
      })
    : await searchPublishedKnowledge(actor, {
        q,
        categoryId,
        locale: locale === "EN" || locale === "MS" || locale === "BOTH" ? locale : undefined,
        page,
      });

  const filters = { q, status, categoryId, locale };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        title="Articles"
        description={
          canManage
            ? "Manage drafts, reviews, and published knowledge articles."
            : "Search published IT knowledge articles."
        }
        action={canCreate ? { href: "/knowledge/new", label: "New article" } : undefined}
      />
      <Flash notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <Panel>
        <form className="grid gap-3 md:grid-cols-4" method="get">
          <input
            name="q"
            defaultValue={q}
            placeholder="Search title, number, or content"
            className={`${inputClass} md:col-span-2`}
          />
          {canManage ? (
            <select name="status" defaultValue={status} className={inputClass}>
              <option value="">Any status</option>
              {KNOWLEDGE_STATUSES.map((item) => (
                <option key={item} value={item}>
                  {knowledgeStatusLabel(item)}
                </option>
              ))}
            </select>
          ) : (
            <select name="locale" defaultValue={locale} className={inputClass}>
              <option value="">Any language</option>
              {KNOWLEDGE_LOCALES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          )}
          <select name="categoryId" defaultValue={categoryId} className={inputClass}>
            <option value="">Any category</option>
            {categories.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <button className="rounded-md border border-slate-300 px-4 py-2 text-sm md:w-fit" type="submit">
            Apply filters
          </button>
        </form>
      </Panel>

      {result.items.length === 0 ? (
        <EmptyState>No articles match these filters.</EmptyState>
      ) : (
        <Panel>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-2 py-2 font-medium">Article</th>
                  <th className="px-2 py-2 font-medium">Category</th>
                  {canManage ? <th className="px-2 py-2 font-medium">Status</th> : null}
                  <th className="px-2 py-2 font-medium">Language</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-2 py-3">
                      <Link href={`/knowledge/${item.id}`} className="font-medium text-[#0b1f3a] hover:underline">
                        {"number" in item ? item.number : ""} · {item.title}
                      </Link>
                    </td>
                    <td className="px-2 py-3 text-slate-600">{item.category?.name ?? "—"}</td>
                    {canManage ? (
                      <td className="px-2 py-3">
                        {"status" in item && item.status ? (
                          <KnowledgeStatusBadge status={String(item.status)} />
                        ) : (
                          "—"
                        )}
                      </td>
                    ) : null}
                    <td className="px-2 py-3 text-slate-600">{"locale" in item ? String(item.locale) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={result.page}
            pageSize={result.pageSize}
            total={result.total}
            hrefFor={(nextPage) => hrefWith("/knowledge/articles", filters, nextPage)}
          />
        </Panel>
      )}
    </div>
  );
}
