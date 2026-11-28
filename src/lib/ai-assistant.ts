export const AI_ASSISTANT_SUGGESTIONS = [
  "Laptop cannot connect to office Wi-Fi.",
  "Cannot access shared network folders.",
  "Printer cannot print.",
  "Microsoft Outlook cannot send or receive email.",
  "Computer is running slowly.",
  "VPN connection failed.",
  "Cannot access an internal application.",
] as const;

export function titleFromFirstMessage(content: string) {
  const cleaned = content.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New conversation";
  return cleaned.length > 60 ? `${cleaned.slice(0, 57)}…` : cleaned;
}
