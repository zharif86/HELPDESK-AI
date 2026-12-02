import "server-only";

import { SESSION_COOKIE } from "@/lib/session-cookie";

/** Cookie name used for authenticated sessions. */
export const SESSION_COOKIE_NAME = SESSION_COOKIE;

export function sessionCookieSecureFlag() {
  return process.env.NODE_ENV === "production";
}

/** Options applied when establishing a session cookie. */
export function sessionCookieSetOptions(expiresAt: Date) {
  return {
    httpOnly: true as const,
    sameSite: "lax" as const,
    secure: sessionCookieSecureFlag(),
    path: "/",
    expires: expiresAt,
  };
}

/**
 * Options applied when clearing the session cookie.
 * maxAge: 0 expires the cookie on the client for path "/".
 */
export function sessionCookieClearOptions() {
  return {
    httpOnly: true as const,
    sameSite: "lax" as const,
    secure: sessionCookieSecureFlag(),
    path: "/",
    maxAge: 0,
  };
}
