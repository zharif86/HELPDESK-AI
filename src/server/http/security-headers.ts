/**
 * Wave B3 — CSP Report-Only and conditional HSTS builders.
 * Imported by next.config.ts and tests (no server-only).
 */

export type SecurityHeaderEnv = {
  NODE_ENV?: string;
  ENABLE_HSTS?: string;
};

/**
 * Content-Security-Policy-Report-Only for the App Router UI.
 *
 * Exceptions (documented):
 * - script-src 'unsafe-inline' / 'unsafe-eval': Next.js App Router / Turbopack
 *   inline bootstrapping in development and some production hydration paths.
 * - style-src 'unsafe-inline': Tailwind / component inline styles.
 * No broad https: wildcards for script/connect.
 */
export function contentSecurityPolicyReportOnly() {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
  ].join("; ");
}

/** HSTS only when production AND ENABLE_HSTS=true (HTTPS deployments). No preload/includeSubDomains. */
export function strictTransportSecurity(env: SecurityHeaderEnv = process.env) {
  const production = env.NODE_ENV === "production";
  const enabled = String(env.ENABLE_HSTS ?? "").trim().toLowerCase() === "true";
  if (!production || !enabled) return null;
  return "max-age=31536000";
}

export function buildAppSecurityHeaders(env: SecurityHeaderEnv = process.env) {
  const headers: Array<{ key: string; value: string }> = [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-DNS-Prefetch-Control", value: "off" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=()",
    },
    {
      key: "Content-Security-Policy-Report-Only",
      value: contentSecurityPolicyReportOnly(),
    },
  ];
  const hsts = strictTransportSecurity(env);
  if (hsts) headers.push({ key: "Strict-Transport-Security", value: hsts });
  return headers;
}
