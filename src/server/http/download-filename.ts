/** Safe Content-Disposition filename helpers (KB-R06). */

export function asciiDownloadFilename(originalName: string) {
  const base = originalName.split(/[/\\]/).pop()?.trim() || "attachment";
  const cleaned = base.replace(/[^\w.\- ()[\]]+/g, "_").replace(/_+/g, "_").slice(0, 120);
  return cleaned.length > 0 ? cleaned : "attachment";
}

export function contentDispositionAttachment(originalName: string) {
  const ascii = asciiDownloadFilename(originalName);
  const encoded = encodeURIComponent(originalName.split(/[/\\]/).pop()?.trim() || ascii)
    .replace(/['()]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
