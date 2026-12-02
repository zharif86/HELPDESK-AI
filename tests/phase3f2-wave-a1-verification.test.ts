import { beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE } from "../src/lib/session-cookie";
import { hashSessionToken } from "../src/server/auth/tokens";
import {
  SESSION_COOKIE_NAME,
  sessionCookieClearOptions,
  sessionCookieSetOptions,
} from "../src/server/auth/session-cookie-options";
import {
  loginWithPassword,
  logoutCurrentSession,
  resolveSession,
  resetLoginLimiters,
} from "../src/server/services/auth-service";
import { clearSessionCookie, readSessionCookie, setSessionCookie } from "../src/server/auth/cookie";
import { createTicket, getTicket } from "../src/server/services/ticket-service";
import { uploadTicketAttachment } from "../src/server/services/attachment-service";
import { createAccount, prisma, resetDatabase, TEST_PASSWORD } from "./helpers";

type CookieRecord = { value: string; options?: Record<string, unknown> };
const cookieJar = new Map<string, CookieRecord>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get(name: string) {
      const row = cookieJar.get(name);
      return row ? { name, value: row.value } : undefined;
    },
    set(name: string, value: string, options?: Record<string, unknown>) {
      cookieJar.set(name, { value, options });
    },
  }),
  headers: async () =>
    new Headers({
      host: "localhost:3000",
      "user-agent": "wave-a1-verification",
    }),
}));

const meta = { ipAddress: null, userAgent: "wave-a1" };
const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const TEXT_BYTES = [72, 101, 108, 108, 111];

function fileFrom(name: string, type: string, bytes: number[]) {
  return new File([new Uint8Array(bytes)], name, { type });
}

describe("Phase 3F.2 Wave A.1 — logout HTTP/cookie verification", () => {
  beforeEach(async () => {
    cookieJar.clear();
    await resetDatabase();
    await resetLoginLimiters();
  });

  it("documents session cookie clear attributes (name, path, httpOnly, sameSite, maxAge)", () => {
    expect(SESSION_COOKIE_NAME).toBe("helpdesk_session");
    expect(SESSION_COOKIE).toBe("helpdesk_session");
    const clear = sessionCookieClearOptions();
    expect(clear).toEqual({
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
    const set = sessionCookieSetOptions(new Date("2030-01-01T00:00:00.000Z"));
    expect(set.httpOnly).toBe(true);
    expect(set.sameSite).toBe("lax");
    expect(set.path).toBe("/");
    expect(set.expires).toEqual(new Date("2030-01-01T00:00:00.000Z"));
  });

  it("POST /api/auth/session/end revokes DB session and clears cookie via jar.set options", async () => {
    const { user } = await createAccount({
      name: "Admin",
      email: "a1-post@test.local",
      role: "SYSTEM_ADMIN",
    });
    const login = await loginWithPassword({ email: user.email, password: TEST_PASSWORD }, meta);
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    await setSessionCookie(login.token, login.expiresAt);
    expect(await readSessionCookie()).toBe(login.token);

    const { POST } = await import("../src/app/api/auth/session/end/route");
    const request = new Request("http://localhost:3000/api/auth/session/end", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        cookie: `${SESSION_COOKIE}=${login.token}`,
      },
    });
    const response = await POST(request);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("http://localhost:3000/login");

    const row = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(login.token) },
    });
    expect(row.revokedAt).not.toBeNull();
    expect(await resolveSession(login.token)).toBeNull();

    const cleared = cookieJar.get(SESSION_COOKIE_NAME);
    expect(cleared?.value).toBe("");
    expect(cleared?.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  });

  it("logoutAction-equivalent sequence revokes session and clears cookie", async () => {
    const { user } = await createAccount({
      name: "Admin",
      email: "a1-action@test.local",
      role: "SYSTEM_ADMIN",
    });
    const login = await loginWithPassword({ email: user.email, password: TEST_PASSWORD }, meta);
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    await setSessionCookie(login.token, login.expiresAt);
    // Mirrors logoutAction: revoke then clear (Server Action also uses Next CSRF).
    await logoutCurrentSession(await readSessionCookie(), meta);
    await clearSessionCookie();

    expect(await resolveSession(login.token)).toBeNull();
    const cleared = cookieJar.get(SESSION_COOKIE_NAME);
    expect(cleared?.value).toBe("");
    expect(cleared?.options).toMatchObject({ path: "/", maxAge: 0, httpOnly: true, sameSite: "lax" });
  });

  it("GET does not revoke or clear an active session cookie", async () => {
    const { user } = await createAccount({
      name: "Admin",
      email: "a1-get-active@test.local",
      role: "SYSTEM_ADMIN",
    });
    const login = await loginWithPassword({ email: user.email, password: TEST_PASSWORD }, meta);
    expect(login.ok).toBe(true);
    if (!login.ok) return;

    await setSessionCookie(login.token, login.expiresAt);
    const before = cookieJar.get(SESSION_COOKIE_NAME);

    const { GET } = await import("../src/app/api/auth/session/end/route");
    const response = await GET(
      new Request("http://localhost:3000/api/auth/session/end", {
        method: "GET",
        headers: { host: "localhost:3000", cookie: `${SESSION_COOKIE}=${login.token}` },
      }),
    );
    expect(response.status).toBe(303);

    const row = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(login.token) },
    });
    expect(row.revokedAt).toBeNull();
    expect(await resolveSession(login.token)).not.toBeNull();
    expect(cookieJar.get(SESSION_COOKIE_NAME)?.value).toBe(before?.value);
    expect(cookieJar.get(SESSION_COOKIE_NAME)?.options?.maxAge).not.toBe(0);
  });

  it("GET clears an orphan/invalid cookie without requiring a DB revoke", async () => {
    cookieJar.set(SESSION_COOKIE_NAME, {
      value: "orphan-token",
      options: sessionCookieSetOptions(new Date(Date.now() + 60_000)),
    });

    const { GET } = await import("../src/app/api/auth/session/end/route");
    await GET(new Request("http://localhost:3000/api/auth/session/end", { method: "GET" }));

    const cleared = cookieJar.get(SESSION_COOKIE_NAME);
    expect(cleared?.value).toBe("");
    expect(cleared?.options).toMatchObject({ path: "/", maxAge: 0, httpOnly: true });
  });

  it("rejects cross-origin POST logout without revoking", async () => {
    const { user } = await createAccount({
      name: "Admin",
      email: "a1-csrf@test.local",
      role: "SYSTEM_ADMIN",
    });
    const login = await loginWithPassword({ email: user.email, password: TEST_PASSWORD }, meta);
    expect(login.ok).toBe(true);
    if (!login.ok) return;
    await setSessionCookie(login.token, login.expiresAt);

    const { POST } = await import("../src/app/api/auth/session/end/route");
    const response = await POST(
      new Request("http://localhost:3000/api/auth/session/end", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "https://evil.example",
        },
      }),
    );
    expect(response.status).toBe(403);
    const row = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(login.token) },
    });
    expect(row.revokedAt).toBeNull();
  });
});

describe("Phase 3F.2 Wave A.1 — historical activity classification", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("hides legacy filename summaries when metadata.attachmentId joins an internal attachment", async () => {
    const employee = await createAccount({
      name: "Staff",
      email: "a1-hist-emp@test.local",
      role: "EMPLOYEE",
    });
    const manager = await createAccount({
      name: "Manager",
      email: "a1-hist-mgr@test.local",
      role: "IT_MANAGER",
    });
    const category = await prisma.ticketCategory.findFirstOrThrow({ where: { code: "NETWORK" } });
    const ticket = await createTicket(employee.actor, {
      title: "Legacy activity classification",
      description: "Ensure historical internal attachment filenames stay hidden.",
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

    const internal = await uploadTicketAttachment(
      manager.actor,
      ticket.id,
      fileFrom("secret-vlan-notes.txt", "text/plain", TEXT_BYTES),
      { isInternal: true },
    );
    const publicFile = await uploadTicketAttachment(
      employee.actor,
      ticket.id,
      fileFrom("public.png", "image/png", PNG_BYTES),
    );

    // Simulate pre-Wave-A summary that embedded the filename, with incomplete metadata
    // but a resolvable attachmentId (authoritative join path).
    const internalActivity = await prisma.ticketActivity.findFirstOrThrow({
      where: {
        ticketId: ticket.id,
        action: "ticket.attachment_uploaded",
      },
      orderBy: { createdAt: "asc" },
    });
    await prisma.ticketActivity.update({
      where: { id: internalActivity.id },
      data: {
        summary: `Attachment uploaded: ${internal.originalName}.`,
        metadata: { attachmentId: internal.id, mimeType: "text/plain" },
      },
    });

    const forEmployee = await getTicket(employee.actor, ticket.id);
    expect(forEmployee).not.toBeNull();
    expect(forEmployee!.activities.some((item) => item.summary.includes("secret-vlan-notes"))).toBe(
      false,
    );
    expect(forEmployee!.activities.some((item) => item.summary.includes("public.png"))).toBe(true);

    const forManager = await getTicket(manager.actor, ticket.id);
    expect(forManager!.activities.some((item) => item.summary.includes("secret-vlan-notes"))).toBe(
      true,
    );
    expect(publicFile.id).toBeTruthy();
  });
});
