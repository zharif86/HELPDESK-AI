import { knowledgeStatusLabel } from "@/lib/knowledge";

const STATUS_CLASS: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  IN_REVIEW: "bg-amber-50 text-amber-800",
  APPROVED: "bg-sky-50 text-sky-800",
  PUBLISHED: "bg-emerald-50 text-emerald-800",
  ARCHIVED: "bg-rose-50 text-rose-800",
};

export function KnowledgeStatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_CLASS[status] ?? "bg-slate-100 text-slate-700"}`}>
      {knowledgeStatusLabel(status)}
    </span>
  );
}
