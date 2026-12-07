import { minimisePersonalInformation } from "@/server/ai/prepare-content";

/**
 * Build a technician-facing troubleshooting summary for AI-to-Ticket drafts.
 * Applies pattern-based minimisation; does not rewrite the stored conversation.
 * Prefer technical symptoms / steps over raw chat dumps.
 */
export function buildTechnicalTroubleshootingSummary(
  messages: Array<{ role: string; content: string; status: string }>,
  knowledgeRefs: string[],
) {
  const lines: string[] = [
    "AI Assistant troubleshooting summary (sanitised for Helpdesk)",
    "",
    "Technical notes from the conversation:",
  ];

  const relevant = messages
    .filter((message) => message.status === "COMPLETE")
    .slice(-8);

  for (const message of relevant) {
    const label = message.role === "USER" ? "Reported" : "Assistant guidance";
    const cleaned = minimisePersonalInformation(message.content)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 400);
    if (!cleaned) continue;
    // Drop lines that are only residual redaction markers with no technical content.
    if (/^(\[redacted-[a-z]+\][\s.]*)+$/i.test(cleaned)) continue;
    lines.push(`- ${label}: ${cleaned}`);
  }

  if (knowledgeRefs.length) {
    lines.push("", `Knowledge Base references: ${knowledgeRefs.join(", ")}`);
  }
  lines.push(
    "",
    "Outcome: User requested further assistance via Helpdesk ticket.",
    "Note: Personal contact details and secrets were redacted from this summary where patterns matched.",
  );
  return lines.join("\n").slice(0, 6000);
}

export function buildSanitisedTicketDescription(summary: string) {
  return [
    "Problem reported via AI IT Assistant.",
    "",
    minimisePersonalInformation(summary),
    "",
    "Please investigate and advise.",
  ]
    .join("\n")
    .slice(0, 8000);
}
