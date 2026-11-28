import { z } from "zod";
import { optionalText } from "@/server/validators/common";

const locale = z.enum(["EN", "MS", "BOTH"]);

export const createKnowledgeCategorySchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, { error: "Enter a category code." })
    .max(40)
    .regex(/^[A-Z0-9_]+$/, { error: "Use uppercase letters, numbers, and underscores." }),
  name: z.string().trim().min(2, { error: "Enter the category name." }).max(120),
  description: optionalText(500),
  parentId: z
    .string()
    .trim()
    .max(64)
    .transform((value) => (value.length === 0 ? null : value)),
  isActive: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(9999),
});

export const updateKnowledgeCategorySchema = createKnowledgeCategorySchema.omit({ code: true });

export const createKnowledgeTagSchema = z.object({
  name: z.string().trim().min(2, { error: "Enter a tag name." }).max(80),
});

const articleBody = {
  title: z.string().trim().min(5, { error: "Enter an article title." }).max(200),
  categoryId: z.string().trim().min(1, { error: "Choose a category." }),
  problemDescription: z
    .string()
    .trim()
    .min(10, { error: "Describe the problem." })
    .max(8000),
  symptoms: optionalText(4000),
  possibleCauses: optionalText(4000),
  prerequisites: optionalText(2000),
  solutionSteps: z.string().trim().min(10, { error: "Enter solution steps." }).max(16000),
  warnings: optionalText(4000),
  escalationConditions: optionalText(4000),
  keywords: optionalText(500),
  locale,
  tagNames: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
};

export const createKnowledgeArticleSchema = z.object(articleBody);

export const updateKnowledgeArticleSchema = z.object({
  ...articleBody,
  changeSummary: optionalText(500),
});

export const knowledgeReviewNoteSchema = z
  .object({
    note: z.string().max(2000).optional(),
  })
  .transform((value) => {
    const trimmed = value.note?.trim() ?? "";
    return { note: trimmed.length === 0 ? null : trimmed };
  });

export const knowledgeFeedbackSchema = z
  .object({
    helpful: z.boolean(),
    comment: z.string().max(1000).optional(),
  })
  .transform((value) => {
    const trimmed = value.comment?.trim() ?? "";
    return { helpful: value.helpful, comment: trimmed.length === 0 ? null : trimmed };
  });

export const searchPublishedKnowledgeSchema = z.object({
  q: optionalText(200),
  categoryId: z
    .string()
    .trim()
    .max(64)
    .transform((value) => (value.length === 0 ? null : value))
    .optional(),
  tagSlug: z
    .string()
    .trim()
    .max(80)
    .transform((value) => (value.length === 0 ? null : value))
    .optional(),
  locale: z.enum(["EN", "MS", "BOTH"]).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional(),
});

export type CreateKnowledgeCategoryInput = z.infer<typeof createKnowledgeCategorySchema>;
export type UpdateKnowledgeCategoryInput = z.infer<typeof updateKnowledgeCategorySchema>;
export type CreateKnowledgeTagInput = z.infer<typeof createKnowledgeTagSchema>;
export type CreateKnowledgeArticleInput = z.infer<typeof createKnowledgeArticleSchema>;
export type UpdateKnowledgeArticleInput = z.infer<typeof updateKnowledgeArticleSchema>;
export type SearchPublishedKnowledgeInput = z.infer<typeof searchPublishedKnowledgeSchema>;
