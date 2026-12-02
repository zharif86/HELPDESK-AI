import "server-only";

import { cookies } from "next/headers";
import {
  SESSION_COOKIE_NAME,
  sessionCookieClearOptions,
  sessionCookieSetOptions,
} from "@/server/auth/session-cookie-options";

export async function setSessionCookie(token: string, expiresAt: Date) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE_NAME, token, sessionCookieSetOptions(expiresAt));
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.set(SESSION_COOKIE_NAME, "", sessionCookieClearOptions());
}

export async function readSessionCookie() {
  return (await cookies()).get(SESSION_COOKIE_NAME)?.value;
}
