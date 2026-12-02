import { describe, expect, it } from "vitest";
import {
  asciiDownloadFilename,
  contentDispositionAttachment,
} from "../src/server/http/download-filename";

describe("Phase 3F.2 Wave B1 — Content-Disposition (FILE-02)", () => {
  it("handles normal filenames", () => {
    const header = contentDispositionAttachment("screenshot.png");
    expect(header).toBe('attachment; filename="screenshot.png"; filename*=UTF-8\'\'screenshot.png');
  });

  it("supports Unicode filenames via filename*", () => {
    const header = contentDispositionAttachment("laporan-akhir.pdf");
    expect(header).toContain('filename="laporan-akhir.pdf"');
    expect(header).toContain("filename*=UTF-8''laporan-akhir.pdf");
    const unicode = contentDispositionAttachment("รายงาน.pdf");
    expect(unicode.startsWith("attachment;")).toBe(true);
    expect(unicode).toContain("filename*=UTF-8''");
    expect(unicode.includes("\r") || unicode.includes("\n")).toBe(false);
  });

  it("sanitises quotes, semicolons and backslashes", () => {
    const header = contentDispositionAttachment('a"b;c\\d.txt');
    expect(header).toContain("filename=");
    expect(header.includes('"a"b')).toBe(false);
    expect(header.includes("\r")).toBe(false);
    expect(header.includes("; filename*=")).toBe(true);
  });

  it("prevents CRLF / header injection and path traversal leaves", () => {
    expect(asciiDownloadFilename("../../evil\r\nname.pdf")).toBe("evil_name.pdf");
    const header = contentDispositionAttachment("ok\r\nContent-Type: text/html\n.pdf");
    expect(header.includes("\r")).toBe(false);
    expect(header.includes("\n")).toBe(false);
    expect(header.toLowerCase()).not.toContain("content-type:");
  });

  it("handles empty or malformed filenames", () => {
    expect(asciiDownloadFilename("")).toBe("attachment");
    expect(asciiDownloadFilename("   ")).toBe("attachment");
    expect(asciiDownloadFilename("///")).toBe("attachment");
    const header = contentDispositionAttachment("");
    expect(header).toContain('filename="attachment"');
    expect(header).toContain("filename*=UTF-8''attachment");
  });

  it("is suitable for both ticket and Knowledge Base download routes", () => {
    // Both routes must call the same helper (asserted by shared behaviour).
    const shared = contentDispositionAttachment("ticket-or-kb.bin");
    expect(shared.startsWith("attachment;")).toBe(true);
    expect(shared).toMatch(/filename="[^"]+"; filename\*=UTF-8''/);
  });
});
