import "server-only";

/**
 * Allowed attachment MIME types for tickets and Knowledge Base.
 * Detection is content-based (magic bytes / text policy). Client `file.type` is never trusted.
 */
export const ATTACHMENT_MIME_EXTENSIONS: Record<string, readonly string[]> = {
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/webp": ["webp"],
  "application/pdf": ["pdf"],
  "text/plain": ["txt", "log"],
};

export type AllowedAttachmentMime = keyof typeof ATTACHMENT_MIME_EXTENSIONS;

/**
 * text/plain acceptance policy:
 * - Content must not match a known binary signature (PNG/JPEG/WebP/PDF).
 * - Content must not contain NUL bytes.
 * - Control characters other than tab/LF/CR must be rare (< 2% of bytes).
 * - This is a best-effort text gate, not a full encoding/malware scanner.
 */
export function looksLikePlainText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  let suspiciousControls = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i]!;
    if (b === 0) return false;
    if (b < 0x09 || (b > 0x0d && b < 0x20) || b === 0x7f) {
      suspiciousControls += 1;
    }
  }
  return suspiciousControls / bytes.length < 0.02;
}

function matchBinaryMime(bytes: Uint8Array): AllowedAttachmentMime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return "application/pdf";
  }
  return null;
}

/**
 * Detect allowed MIME from file bytes only. Ignores client-declared type and filename.
 * Returns null when content is not a permitted type.
 */
function isKnownDisallowedBinary(bytes: Uint8Array): boolean {
  // DOS/Windows PE
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) return true;
  // ELF
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  ) {
    return true;
  }
  return false;
}

export function detectAllowedAttachmentMime(bytes: Uint8Array): AllowedAttachmentMime | null {
  if (bytes.length === 0) return null;
  if (isKnownDisallowedBinary(bytes)) return null;
  const binary = matchBinaryMime(bytes);
  if (binary) return binary;
  if (looksLikePlainText(bytes)) return "text/plain";
  return null;
}

export function extensionForFilename(name: string) {
  const parts = name.toLowerCase().split(".");
  return parts.length > 1 ? parts.at(-1)! : "";
}

/**
 * Resolve MIME + extension for upload. Client MIME is ignored.
 * Extension must match the content-detected type.
 */
export function resolveAttachmentContent(bytes: Uint8Array, originalName: string): {
  mimeType: AllowedAttachmentMime;
  extension: string;
} {
  const mimeType = detectAllowedAttachmentMime(bytes);
  if (!mimeType) {
    throw new Error("UNSUPPORTED_CONTENT");
  }
  const extension = extensionForFilename(originalName);
  const allowedExt = ATTACHMENT_MIME_EXTENSIONS[mimeType];
  if (!allowedExt.includes(extension)) {
    throw new Error("EXTENSION_MISMATCH");
  }
  return { mimeType, extension };
}
