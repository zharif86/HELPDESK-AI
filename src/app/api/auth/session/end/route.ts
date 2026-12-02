import { NextResponse } from "next/server";
import { clearSessionCookie, readSessionCookie } from "@/server/auth/cookie";
import { getRequestMeta } from "@/server/http/request-meta";
import { evaluateSameOrigin } from "@/server/http/same-origin";
import {
  logoutCurrentSession,
  prepareGetSessionEnd,
} from "@/server/services/auth-service";

function loginRedirect(request: Request) {
  return NextResponse.redirect(new URL("/login", request.url), 303);
}

/**
 * GET must not revoke sessions (AUTH-01).
 * Only clears the cookie when the session is already invalid/absent.
 */
export async function GET(request: Request) {
  const token = await readSessionCookie();
  const { clearCookie } = await prepareGetSessionEnd(token);
  if (clearCookie) await clearSessionCookie();
  return loginRedirect(request);
}

/**
 * POST revokes the current DB session then clears the cookie.
 * Same-origin (Origin/Referer) check mitigates CSRF on cookie auth.
 */
export async function POST(request: Request) {
  const trustProxy = process.env.TRUST_PROXY === "true";
  const originCheck = evaluateSameOrigin({
    origin: request.headers.get("origin"),
    referer: request.headers.get("referer"),
    host: request.headers.get("host"),
    forwardedHost: request.headers.get("x-forwarded-host"),
    forwardedProto: request.headers.get("x-forwarded-proto"),
    trustProxy,
  });
  if (originCheck !== "ok") {
    return NextResponse.json(
      { error: "This request could not be verified. Reload the page and try again." },
      { status: 403 },
    );
  }

  const meta = await getRequestMeta();
  const token = await readSessionCookie();
  await logoutCurrentSession(token, meta);
  await clearSessionCookie();
  return loginRedirect(request);
}
