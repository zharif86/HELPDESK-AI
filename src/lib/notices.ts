const NOTICES: Record<string, string> = {
  created: "Record created.",
  updated: "Changes saved.",
  deactivated: "Account deactivated and signed out.",
  reactivated: "Account reactivated.",
  "password-reset": "Temporary password saved. The person must change it at the next sign-in.",
  "password-changed": "Password changed.",
  "role-created": "Role created.",
  "role-updated": "Role permissions saved.",
  "role-deleted": "Role deleted.",
  "settings-saved": "Organisation settings saved.",
  "ticket-created": "Ticket submitted.",
  "ticket-updated": "Ticket updated.",
  "ticket-assigned": "Technician assigned.",
  "ticket-status": "Ticket status updated.",
  "ticket-comment": "Comment added.",
  "knowledge-created": "Knowledge article draft created.",
  "knowledge-updated": "Knowledge article saved.",
  "knowledge-submitted": "Article submitted for review.",
  "knowledge-approved": "Article approved.",
  "knowledge-rejected": "Article returned to draft.",
  "knowledge-published": "Article published.",
  "knowledge-archived": "Article archived.",
  "knowledge-restored": "Article restored to draft.",
  "knowledge-feedback": "Thank you for your feedback.",
  "knowledge-attachment": "Attachment uploaded.",
  "knowledge-attachment-removed": "Attachment removed.",
  "knowledge-category-created": "Knowledge category created.",
  "knowledge-category-updated": "Knowledge category saved.",
  "knowledge-tag-created": "Knowledge tag created.",
  "conversation-deleted": "Conversation deleted.",
};

export function noticeMessage(value: string | string[] | undefined) {
  const key = Array.isArray(value) ? value[0] : value;
  if (!key) return null;
  return NOTICES[key] ?? null;
}
