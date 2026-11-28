import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState, Flash, PageHeader, Panel } from "@/components/admin/page";
import { KnowledgeStatusBadge } from "@/components/knowledge/badges";
import {
  KnowledgeAttachmentDeleteForm,
  KnowledgeAttachmentUploadForm,
} from "@/components/knowledge/attachment-form";
import { KnowledgeFeedbackForm, KnowledgeWorkflowPanel } from "@/components/knowledge/workflow-panel";
import { firstParam } from "@/lib/query";
import { requireAnyPagePermission } from "@/server/auth/current-user";
import {
  getKnowledgeArticle,
  listKnowledgeArticleVersions,
} from "@/server/services/knowledge-article-service";
import { AppError, ForbiddenError } from "@/server/errors";

export default async function KnowledgeArticleDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { actor, user } = await requireAnyPagePermission([
    "knowledge.read_published",
    "knowledge.read",
  ]);
  const { id } = await params;
  const query = await searchParams;

  let article;
  try {
    article = await getKnowledgeArticle(actor, id);
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof AppError) notFound();
    throw error;
  }

  const canManage = user.permissions.includes("knowledge.read");
  const canEdit =
    user.permissions.includes("knowledge.update") &&
    (article.status === "DRAFT" || article.status === "APPROVED");
  const canFeedback =
    user.permissions.includes("knowledge.feedback") && article.status === "PUBLISHED";
  const canAttach = user.permissions.includes("knowledge.update") && article.status === "DRAFT";

  const versions = canManage ? await listKnowledgeArticleVersions(actor, article.id) : [];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        title={article.title}
        description={`${article.number} · ${article.category.name} · Version ${article.version}`}
        action={canEdit ? { href: `/knowledge/${article.id}/edit`, label: "Edit article" } : undefined}
      />
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-5">
          <Panel>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <KnowledgeStatusBadge status={article.status} />
              <span className="text-xs text-slate-500">Language: {article.locale}</span>
              {article.tags.map((row) => (
                <span key={row.tagId} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                  {row.tag.name}
                </span>
              ))}
            </div>
            <ArticleSection title="Problem" body={article.problemDescription} />
            <ArticleSection title="Symptoms" body={article.symptoms} />
            <ArticleSection title="Possible causes" body={article.possibleCauses} />
            <ArticleSection title="Prerequisites" body={article.prerequisites} />
            <ArticleSection title="Solution steps" body={article.solutionSteps} />
            <ArticleSection title="Warnings" body={article.warnings} />
            <ArticleSection title="Escalation" body={article.escalationConditions} />
          </Panel>

          <Panel>
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Attachments</h2>
            {article.attachments.length === 0 ? (
              <EmptyState>No attachments.</EmptyState>
            ) : (
              <ul className="space-y-2">
                {article.attachments.map((file) => (
                  <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <a
                      href={`/api/knowledge/attachments/${file.id}`}
                      className="text-[#0b1f3a] hover:underline"
                    >
                      {file.originalName}
                    </a>
                    <span className="text-xs text-slate-500">
                      {(file.sizeBytes / 1024).toFixed(1)} KB · {file.uploadedBy.name}
                    </span>
                    {canAttach ? (
                      <KnowledgeAttachmentDeleteForm articleId={article.id} attachmentId={file.id} />
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {canAttach ? (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <KnowledgeAttachmentUploadForm articleId={article.id} />
              </div>
            ) : null}
          </Panel>

          {canManage ? (
            <Panel>
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Version history</h2>
              {versions.length === 0 ? (
                <EmptyState>No versions recorded.</EmptyState>
              ) : (
                <ul className="space-y-2 text-sm">
                  {versions.map((version) => (
                    <li key={version.id} className="rounded-md border border-slate-100 px-3 py-2">
                      <p className="font-medium text-slate-900">
                        v{version.version} · {version.status.replaceAll("_", " ")}
                      </p>
                      <p className="text-xs text-slate-500">
                        {version.changeSummary ?? "No summary"} ·{" "}
                        {version.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          ) : null}

          {canManage && article.reviews.length > 0 ? (
            <Panel>
              <h2 className="mb-3 text-sm font-semibold text-slate-900">Review history</h2>
              <ul className="space-y-2 text-sm">
                {article.reviews.map((review) => (
                  <li key={review.id} className="rounded-md border border-slate-100 px-3 py-2">
                    <p className="font-medium text-slate-900">
                      {review.action} · {review.fromStatus} to {review.toStatus}
                    </p>
                    <p className="text-xs text-slate-500">
                      {review.actor?.name ?? "System"} · {review.note ?? "No note"}
                    </p>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>

        <aside className="space-y-5">
          <Panel>
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-500">Author</dt>
                <dd>{article.author.name}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-500">Reviewer</dt>
                <dd>{article.reviewer?.name ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-500">Published</dt>
                <dd>
                  {article.publishedAt
                    ? article.publishedAt.toISOString().slice(0, 16).replace("T", " ") + " UTC"
                    : "—"}
                </dd>
              </div>
            </dl>
            <div className="mt-4">
              <Link href="/knowledge/articles" className="text-sm text-[#0b1f3a] hover:underline">
                Back to articles
              </Link>
            </div>
          </Panel>

          <Panel>
            <KnowledgeWorkflowPanel
              articleId={article.id}
              status={article.status}
              canSubmit={user.permissions.includes("knowledge.submit_review")}
              canApprove={user.permissions.includes("knowledge.approve")}
              canPublish={user.permissions.includes("knowledge.publish")}
              canArchive={user.permissions.includes("knowledge.archive")}
            />
          </Panel>

          {canFeedback ? (
            <Panel>
              <KnowledgeFeedbackForm articleId={article.id} />
            </Panel>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function ArticleSection({ title, body }: { title: string; body: string | null | undefined }) {
  if (!body) return null;
  return (
    <section className="mt-4 first:mt-0">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">{body}</p>
    </section>
  );
}
