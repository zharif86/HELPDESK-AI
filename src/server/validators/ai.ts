import { z } from "zod";

export const aiProviderKeySchema = z.enum([
  "disabled",
  "mock",
  "openai",
  "gemini",
  "local_openai",
]);

export const updateAiConfigurationSchema = z
  .object({
    enabled: z.boolean(),
    chatProviderKey: aiProviderKeySchema,
    chatModel: z.string().trim().max(120),
    embeddingProviderKey: aiProviderKeySchema,
    embeddingModel: z.string().trim().max(120),
    embeddingDimensions: z.number().int().min(8).max(4096),
    embeddingVersion: z.string().trim().min(1).max(40),
    maxRequestsPerUserPerHour: z.number().int().min(1).max(10_000),
    requestTimeoutMs: z.number().int().min(1000).max(120_000),
    minRetrievalScore: z.number().min(0).max(1),
  })
  .superRefine((value, ctx) => {
    if (value.enabled && value.chatProviderKey === "disabled") {
      ctx.addIssue({
        code: "custom",
        path: ["chatProviderKey"],
        message: "Select a chat provider when AI is enabled.",
      });
    }
    if (value.enabled && value.embeddingProviderKey === "disabled") {
      ctx.addIssue({
        code: "custom",
        path: ["embeddingProviderKey"],
        message: "Select an embedding provider when AI is enabled.",
      });
    }
    if (value.enabled && value.chatProviderKey !== "disabled" && !value.chatModel) {
      ctx.addIssue({ code: "custom", path: ["chatModel"], message: "Enter a chat model id." });
    }
    if (value.enabled && value.embeddingProviderKey !== "disabled" && !value.embeddingModel) {
      ctx.addIssue({
        code: "custom",
        path: ["embeddingModel"],
        message: "Enter an embedding model id.",
      });
    }
  });

export type UpdateAiConfigurationInput = z.infer<typeof updateAiConfigurationSchema>;
