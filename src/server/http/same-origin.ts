import "server-only";

import { headers } from "next/headers";
import { AppError } from "@/server/errors";

export type SameOriginInput = {
  origin: string | null;
  referer: string | null;
  host: string | null;
  forwardedHost: string | null;
  forwardedProto: string | null;
  trustProxy: boolean;
};

/**
 * Evaluate whether a state-changing request appears same-origin.
 * Requires Origin or Referer to match the request host (CSRF mitigation for cookie auth).
 */
export function evaluateSameOrigin(input: SameOriginInput): "ok" | "reject" {
  const hostHeader = input.trustProxy
    ? input.forwardedHost?.split(",")[0]?.trim() || input.host
    : input.host;
  if (!hostHeader) return "reject";

  const proto = input.trustProxy
    ? input.forwardedProto?.split(",")[0]?.trim() || "http"
    : "http";
  // In production behind TLS terminators, prefer forwarded proto when trusted.
  const expectedHost = hostHeader.toLowerCase();

  const matches = (urlText: string | null) => {
    if (!urlText) return false;
    try {
      const url = new URL(urlText);
      if (url.host.toLowerCase() !== expectedHost) return false;
      if (input.trustProxy) {
        return url.protocol === `${proto}:` || url.protocol === "https:" || url.protocol === "http:";
      }
      return true;
    } catch {
      return false;
    }
  };

  if (input.origin) return matches(input.origin) ? "ok" : "reject";
  if (input.referer) return matches(input.referer) ? "ok" : "reject";
  return "reject";
}

export async function assertSameOriginMutation() {
  const headerList = await headers();
  const result = evaluateSameOrigin({
    origin: headerList.get("origin"),
    referer: headerList.get("referer"),
    host: headerList.get("host"),
    forwardedHost: headerList.get("x-forwarded-host"),
    forwardedProto: headerList.get("x-forwarded-proto"),
    trustProxy: process.env.TRUST_PROXY === "true",
  });
  if (result !== "ok") {
    throw new AppError("This request could not be verified. Reload the page and try again.");
  }
}
