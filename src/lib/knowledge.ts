export const KNOWLEDGE_STATUSES = [
  "DRAFT",
  "IN_REVIEW",
  "APPROVED",
  "PUBLISHED",
  "ARCHIVED",
] as const;

export const KNOWLEDGE_LOCALES = [
  { value: "EN", label: "English" },
  { value: "MS", label: "Bahasa Melayu" },
  { value: "BOTH", label: "English & Bahasa Melayu" },
] as const;

export function knowledgeStatusLabel(status: string) {
  return status.replaceAll("_", " ");
}
