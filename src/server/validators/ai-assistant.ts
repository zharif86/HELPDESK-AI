import { z } from "zod";

export const createAiConversationSchema = z.object({
  title: z.string().trim().max(120).optional(),
});

export const renameAiConversationSchema = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(120),
});

export const sendAiMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Enter a message.")
    .max(4000, "Keep messages under 4,000 characters."),
});

export const aiMessageFeedbackSchema = z.object({
  helpful: z.boolean(),
  comment: z.string().trim().max(500).optional().or(z.literal("")),
});

export type SendAiMessageInput = z.infer<typeof sendAiMessageSchema>;
export type RenameAiConversationInput = z.infer<typeof renameAiConversationSchema>;
export type AiMessageFeedbackInput = z.infer<typeof aiMessageFeedbackSchema>;
