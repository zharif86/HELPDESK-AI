import Link from "next/link";
import { EmptyState, Flash, PageHeader, Panel } from "@/components/admin/page";
import { firstParam } from "@/lib/query";
import { requireAnyPagePermission } from "@/server/auth/current-user";
import { getKnowledgeDashboardStats } from "@/server/services/knowledge-article-service";
import {
  listKnowledgeArticles,
  searchPublishedKnowledge,
} from "@/server/services/knowledge-article-service";
import { KnowledgeStatusBadge } from "@/components/knowledge/badges";

export default async function KnowledgeDashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { actor, user } = await requireAnyPagePermission([
    "knowledge.read_published",
    "knowledge.read",
  ]);
  const params = await searchParams;
  const canManage = user.permissions.includes("knowledge.create");
  const stats = await getKnowledgeDashboardStats(actor);
  const recent =
    stats.mode === "manage"
      ? await listKnowledgeArticles(actor, { page: 1 })
      : await searchPublishedKnowledge(actor, { page: 1 });

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        title="Knowledge Base"
        description="IT guidance articles for common workplace issues. Only published content is available to all staff."
        action={
          canManage
            ? { href: "/knowledge/new", label: "New article" }
            : { href: "/knowledge/articles", label: "Browse articles" }
        }
      />
      <Flash notice={firstParam(params.notice)} error={firstParam(params.error)} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stats.mode === "manage" ? (
          <>
            <StatCard label="Drafts" value={stats.draft} href="/knowledge/articles?status=DRAFT" />
            <StatCard label="In review" value={stats.inReview} href="/knowledge/articles?status=IN_REVIEW" />
            <StatCard label="Approved" value={stats.approved} href="/knowledge/articles?status=APPROVED" />
            <StatCard label="Published" value={stats.published} href="/knowledge/articles?status=PUBLISHED" />
            <StatCard label="Archived" value={stats.archived} href="/knowledge/articles?status=ARCHIVED" />
            <StatCard label="Total articles" value={stats.total} href="/knowledge/articles" />
          </>
        ) : (
          <StatCard label="Published articles" value={stats.published} href="/knowledge/articles" />
        )}
      </div>

      <Panel>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            {stats.mode === "manage" ? "Recent articles" : "Latest published"}
          </h2>
          <div className="flex flex-wrap gap-3 text-sm">
            <Link href="/knowledge/articles" className="text-[#0b1f3a] hover:underline">
              All articles
            </Link>
            {canManage ? (
              <>
                <Link href="/knowledge/categories" className="text-[#0b1f3a] hover:underline">
                  Categories
                </Link>
                <Link href="/knowledge/tags" className="text-[#0b1f3a] hover:underline">
                  Tags
                </Link>
              </>
            ) : null}
          </div>
        </div>
        {"items" in recent && recent.items.length === 0 ? (
          <EmptyState>No articles yet.</EmptyState>
        ) : (
          <ul className="divide-y divide-slate-100">
            {recent.items.slice(0, 8).map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <Link href={`/knowledge/${item.id}`} className="font-medium text-slate-900 hover:underline">
                    {"number" in item ? item.number : ""} · {item.title}
                  </Link>
                  <p className="text-xs text-slate-500">
                    {item.category?.name ?? "Uncategorised"}
                    {"status" in item && item.status ? (
                      <>
                        {" "}
                        · <KnowledgeStatusBadge status={String(item.status)} />
                      </>
                    ) : null}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function StatCard({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link href={href} className="rounded-lg border border-slate-200 bg-white p-4 hover:border-slate-300">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
    </Link>
  );
}
