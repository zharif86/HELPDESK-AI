/**
 * Safe Content-Disposition helpers (KB-R06 / FILE-02).
 * Shared by Knowledge Base and ticket attachment downloads.
 */

function basenameOnly(originalName: string) {
  // Replace control chars with underscore (keeps a visible separator; blocks header injection).
  const stripped = originalName.replace(/[\r\n\0]+/g, "_").trim();
  return stripped.split(/[/\\]/).pop()?.trim() || "attachment";
}

/** ASCII-safe fallback filename for the filename= parameter. */
export function asciiDownloadFilename(originalName: string) {
  const base = basenameOnly(originalName);
  const cleaned = base.replace(/[^\w.\- ()[\]]+/g, "_").replace(/_+/g, "_").slice(0, 120);
  return cleaned.length > 0 ? cleaned : "attachment";
}

/**
 * Content-Disposition: attachment with ASCII filename + RFC 5987 filename*.
 * Strips path segments and CRLF/NUL to prevent header injection.
 */
export function contentDispositionAttachment(originalName: string) {
  const leaf = basenameOnly(originalName);
  const ascii = asciiDownloadFilename(leaf);
  const encoded = encodeURIComponent(leaf || ascii).replace(
    /['()]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  // Double-quote ascii value; asciiDownloadFilename already removed quotes/control chars.
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
