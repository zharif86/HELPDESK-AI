import { z } from "zod";
import { optionalId, optionalText } from "@/server/validators/common";

const impact = z.enum(["HIGH", "MEDIUM", "LOW"]);
const urgency = z.enum(["HIGH", "MEDIUM", "LOW"]);

export const prepareAiTicketDraftSchema = z.object({
  conversationId: z.string().trim().min(1),
});

export const confirmAiTicketSchema = z.object({
  submissionId: z.string().trim().min(1),
  idempotencyKey: z.string().trim().min(16).max(80),
  title: z.string().trim().min(5).max(160),
  description: z.string().trim().min(10).max(8000),
  categoryId: z.string().trim().min(1),
  subcategoryId: optionalId,
  impact,
  urgency,
  affectedEquipment: optionalText(200),
  assetTag: optionalText(80),
  incidentLocationId: optionalId,
  contactName: optionalText(120),
  contactEmail: z
    .union([z.literal(""), z.email({ error: "Enter a valid contact email." })])
    .transform((value) => value || null),
  contactPhone: optionalText(40),
  confirm: z.enum(["yes"], { error: "Confirm ticket submission explicitly." }),
});

export type ConfirmAiTicketInput = z.infer<typeof confirmAiTicketSchema>;
