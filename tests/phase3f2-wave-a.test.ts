import { beforeEach, describe, expect, it } from "vitest";
import { hashSessionToken } from "../src/server/auth/tokens";
import { evaluateSameOrigin } from "../src/server/http/same-origin";
import {
  detectAllowedAttachmentMime,
  looksLikePlainText,
  resolveAttachmentContent,
} from "../src/server/files/content-type";
import {
  loginWithPassword,
  logoutCurrentSession,
  prepareGetSessionEnd,
  resolveSession,
  resetLoginLimiters,
} from "../src/server/services/auth-service";
import {
  uploadTicketAttachment,
} from "../src/server/services/attachment-service";
import { uploadKnowledgeAttachment } from "../src/server/services/knowledge-attachment-service";
import {
  createKnowledgeArticle,
} from "../src/server/services/knowledge-article-service";
import { createTicket, getTicket } from "../src/server/services/ticket-service";
import { addTicketComment } from "../src/server/services/ticket-workflow-service";
import { AppError } from "../src/server/errors";
import { createAccount, prisma, resetDatabase, TEST_PASSWORD } from "./helpers";

const meta = { ipAddress: null, userAgent: "wave-a-test" };

const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const JPEG_BYTES = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46];
const PDF_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34];
const TEXT_BYTES = [72, 101, 108, 108, 111, 32, 119, 111, 114, 108, 100];

function fileFrom(name: string, type: string, bytes: number[]) {
  return new File([new Uint8Array(bytes)], name, { type });
}

describe("Phase 3F.2 Wave A — AUTH-01", () => {
  beforeEach(async () => {
    await resetDatabase();
    await resetLoginLimiters();
  });

  it("logout revokes the current database session and rejects reuse", async () => {
    const { user } = await createAccount({
      name: "Admin",
      email: "auth01@test.local",
      role: "SYSTEM_ADMIN",
    });
    const login = await loginWithPassword({ email: user.email, password: TEST_PASSWORD }, meta);
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    expect(await resolveSession(login.token)).not.toBeNull();
    await logoutCurrentSession(login.token, meta);

    const row = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(login.token) },
    });
    expect(row.revokedAt).not.toBeNull();
    expect(await resolveSession(login.token)).toBeNull();
  });

  it("repeated logout is safe", async () => {
    const { user } = await createAccount({
      name: "Admin",
      email: "auth01-repeat@test.local",
      role: "SYSTEM_ADMIN",
    });
    const login = await loginWithPassword({ email: user.email, password: TEST_PASSWORD }, meta);
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    await logoutCurrentSession(login.token, meta);
    await expect(logoutCurrentSession(login.token, meta)).resolves.toBeUndefined();
    await expect(logoutCurrentSession(undefined, meta)).resolves.toBeUndefined();
  });

  it("GET session-end must not clear or revoke a still-valid session", async () => {
    const { user } = await createAccount({
      name: "Admin",
      email: "auth01-get@test.local",
      role: "SYSTEM_ADMIN",
    });
    const login = await loginWithPassword({ email: user.email, password: TEST_PASSWORD }, meta);
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    const plan = await prepareGetSessionEnd(login.token);
    expect(plan.clearCookie).toBe(false);

    const row = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(login.token) },
    });
    expect(row.revokedAt).toBeNull();
    expect(await resolveSession(login.token)).not.toBeNull();
  });

  it("GET session-end clears cookie only when the session is already invalid", async () => {
    expect(await prepareGetSessionEnd(undefined)).toEqual({ clearCookie: true });
    expect(await prepareGetSessionEnd("never-issued-token")).toEqual({ clearCookie: true });

    const { user } = await createAccount({
      name: "Admin",
      email: "auth01-orphan@test.local",
      role: "SYSTEM_ADMIN",
    });
    const token = "already-revoked-token";
    await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: hashSessionToken(token),
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: new Date(),
      },
    });
    expect(await prepareGetSessionEnd(token)).toEqual({ clearCookie: true });
  });

  it("rejects cross-origin state-changing logout requests", () => {
    expect(
      evaluateSameOrigin({
        origin: "https://evil.example",
        referer: null,
        host: "helpdesk.local",
        forwardedHost: null,
        forwardedProto: null,
        trustProxy: false,
      }),
    ).toBe("reject");

    expect(
      evaluateSameOrigin({
        origin: "http://helpdesk.local",
        referer: null,
        host: "helpdesk.local",
        forwardedHost: null,
        forwardedProto: null,
        trustProxy: false,
      }),
    ).toBe("ok");

    expect(
      evaluateSameOrigin({
        origin: null,
        referer: null,
        host: "helpdesk.local",
        forwardedHost: null,
        forwardedProto: null,
        trustProxy: false,
      }),
    ).toBe("reject");
  });
});

describe("Phase 3F.2 Wave A — FILE-01", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("detects permitted content and ignores client MIME", () => {
    expect(detectAllowedAttachmentMime(new Uint8Array(PNG_BYTES))).toBe("image/png");
    expect(detectAllowedAttachmentMime(new Uint8Array(JPEG_BYTES))).toBe("image/jpeg");
    expect(detectAllowedAttachmentMime(new Uint8Array(PDF_BYTES))).toBe("application/pdf");
    expect(detectAllowedAttachmentMime(new Uint8Array(TEXT_BYTES))).toBe("text/plain");
    expect(looksLikePlainText(new Uint8Array([0x00, 0x01, 0x02]))).toBe(false);
    expect(detectAllowedAttachmentMime(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]))).toBeNull();
  });

  it("rejects forged MIME, forged extension, and mismatched signatures on tickets", async () => {
    const employee = await createAccount({
      name: "Staff",
      email: "file01-emp@test.local",
      role: "EMPLOYEE",
    });
    const category = await prisma.ticketCategory.findFirstOrThrow({ where: { code: "HARDWARE" } });
    const ticket = await createTicket(employee.actor, {
      title: "Need attachment checks",
      description: "Validating Wave A file content rules for ticket uploads.",
      categoryId: category.id,
      subcategoryId: "",
      impact: "LOW",
      urgency: "LOW",
      affectedEquipment: "",
      assetTag: "",
      incidentLocationId: "",
      contactName: "",
      contactEmail: "",
      contactPhone: "",
    });

    // Valid PNG
    const valid = await uploadTicketAttachment(
      employee.actor,
      ticket.id,
      fileFrom("screen.png", "application/octet-stream", PNG_BYTES),
    );
    expect(valid.mimeType).toBe("image/png");

    // Forged MIME: random bytes claiming image/png
    await expect(
      uploadTicketAttachment(
        employee.actor,
        ticket.id,
        fileFrom("evil.png", "image/png", [1, 2, 3, 4, 5, 6, 7, 8]),
      ),
    ).rejects.toBeInstanceOf(AppError);

    // Forged extension: PNG bytes with .exe
    await expect(
      uploadTicketAttachment(
        employee.actor,
        ticket.id,
        fileFrom("screen.exe", "image/png", PNG_BYTES),
      ),
    ).rejects.toBeInstanceOf(AppError);

    // Mismatched signature: JPEG bytes named .png
    await expect(
      uploadTicketAttachment(
        employee.actor,
        ticket.id,
        fileFrom("photo.png", "image/png", JPEG_BYTES),
      ),
    ).rejects.toBeInstanceOf(AppError);

    // Unsupported MZ header
    await expect(
      uploadTicketAttachment(
        employee.actor,
        ticket.id,
        fileFrom("tool.txt", "text/plain", [0x4d, 0x5a, 0x90, 0x00, 0x03]),
      ),
    ).rejects.toBeInstanceOf(AppError);

    // Empty
    await expect(
      uploadTicketAttachment(employee.actor, ticket.id, fileFrom("empty.png", "image/png", [])),
    ).rejects.toThrow(/empty/i);

    // Oversized
    const huge = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    await expect(uploadTicketAttachment(employee.actor, ticket.id, huge)).rejects.toThrow(/5 MB/i);

    // text/plain policy: real text OK even if client MIME wrong
    const note = await uploadTicketAttachment(
      employee.actor,
      ticket.id,
      fileFrom("note.txt", "application/octet-stream", TEXT_BYTES),
    );
    expect(note.mimeType).toBe("text/plain");
  });

  it("applies the same content rules on Knowledge Base uploads", async () => {
    const manager = await createAccount({
      name: "Manager",
      email: "file01-kb@test.local",
      role: "IT_MANAGER",
    });
    const category = await prisma.knowledgeCategory.findFirstOrThrow({
      where: { isActive: true },
    });
    const article = await createKnowledgeArticle(manager.actor, {
      title: "Wave A attachment policy",
      categoryId: category.id,
      problemDescription: "Draft article used to verify Knowledge Base upload validation.",
      symptoms: "",
      possibleCauses: "",
      prerequisites: "",
      solutionSteps: "Body content for the draft article used in Wave A FILE-01 tests.",
      warnings: "",
      escalationConditions: "",
      keywords: "wave-a file",
      locale: "EN",
      tagNames: ["wave-a"],
    });

    const ok = await uploadKnowledgeAttachment(
      manager.actor,
      article.id,
      fileFrom("guide.png", "text/plain", PNG_BYTES),
    );
    expect(ok.mimeType).toBe("image/png");

    await expect(
      uploadKnowledgeAttachment(
        manager.actor,
        article.id,
        fileFrom("forged.png", "image/png", [9, 8, 7, 6, 5, 4, 3, 2]),
      ),
    ).rejects.toBeInstanceOf(AppError);

    await expect(
      uploadKnowledgeAttachment(
        manager.actor,
        article.id,
        fileFrom("guide.pdf", "application/pdf", PNG_BYTES),
      ),
    ).rejects.toBeInstanceOf(AppError);

    expect(() => resolveAttachmentContent(new Uint8Array(PDF_BYTES), "doc.pdf")).not.toThrow();
  });
});

describe("Phase 3F.2 Wave A — TKT-01 / TKT-04", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("filters internal activity server-side and hides internal filenames", async () => {
    const employee = await createAccount({
      name: "Staff",
      email: "tkt01-emp@test.local",
      role: "EMPLOYEE",
    });
    const manager = await createAccount({
      name: "Manager",
      email: "tkt01-mgr@test.local",
      role: "IT_MANAGER",
    });
    const category = await prisma.ticketCategory.findFirstOrThrow({ where: { code: "NETWORK" } });
    const ticket = await createTicket(employee.actor, {
      title: "VPN drops after lunch",
      description: "Connection fails intermittently after the midday maintenance window.",
      categoryId: category.id,
      subcategoryId: "",
      impact: "MEDIUM",
      urgency: "MEDIUM",
      affectedEquipment: "",
      assetTag: "",
      incidentLocationId: "",
      contactName: "",
      contactEmail: "",
      contactPhone: "",
    });

    await addTicketComment(manager.actor, ticket.id, {
      body: "Public update: investigating gateway logs.",
      visibility: "PUBLIC",
    });
    await addTicketComment(manager.actor, ticket.id, {
      body: "Internal: secret VLAN id 42",
      visibility: "INTERNAL",
    });
    await uploadTicketAttachment(
      employee.actor,
      ticket.id,
      fileFrom("public.png", "image/png", PNG_BYTES),
    );
    await uploadTicketAttachment(
      manager.actor,
      ticket.id,
      fileFrom("secret-vlan-notes.txt", "text/plain", TEXT_BYTES),
      { isInternal: true },
    );

    const forEmployee = await getTicket(employee.actor, ticket.id);
    expect(forEmployee).not.toBeNull();
    const employeeActions = forEmployee!.activities.map((item) => item.action);
    expect(employeeActions).toContain("ticket.comment_added");
    expect(employeeActions).toContain("ticket.attachment_uploaded");
    expect(employeeActions).not.toContain("ticket.internal_note_added");
    expect(forEmployee!.activities.some((item) => item.summary.includes("secret-vlan-notes"))).toBe(
      false,
    );
    expect(forEmployee!.activities.some((item) => item.summary.includes("Internal attachment"))).toBe(
      false,
    );
    expect(forEmployee!.activities.some((item) => item.summary.includes("public.png"))).toBe(true);

    const forManager = await getTicket(manager.actor, ticket.id);
    expect(forManager!.activities.some((item) => item.action === "ticket.internal_note_added")).toBe(
      true,
    );
    expect(
      forManager!.activities.some(
        (item) => item.action === "ticket.attachment_uploaded" && item.summary === "Internal attachment uploaded.",
      ),
    ).toBe(true);
    expect(forManager!.activities.some((item) => item.summary.includes("secret-vlan-notes"))).toBe(
      false,
    );
  });
});
