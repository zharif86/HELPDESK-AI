import "server-only";

import { prisma } from "@/server/db";
import { FixedWindowLimiter } from "@/server/auth/rate-limit";
import { logger } from "@/server/logger";

/**
 * Wave B4 / B.1 — durable fixed-window limiter backed by PostgreSQL.
 *
 * Atomic upsert (INSERT ... ON CONFLICT) increments count in one statement so
 * concurrent requests cannot lose updates. reset_at is computed in PostgreSQL
 * (avoids JS Date timezone skew). On DB failure: in-memory fallback + warn.
 *
 * IP limiting only when a trusted IP is supplied (TRUST_PROXY + forwarded IP).
 */
export class DurableFixedWindowLimiter {
  private memoryFallback = new FixedWindowLimiter(this.limit, this.windowMs);

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  async check(key: string): Promise<{ allowed: boolean; retryAfterSeconds: number; store: "db" | "memory" }> {
    const nowMs = Date.now();
    const windowSeconds = Math.max(1, Math.ceil(this.windowMs / 1000));
    try {
      const rows = await prisma.$queryRaw<Array<{ count: number; reset_at: Date }>>`
        INSERT INTO "rate_limit_buckets" ("key", "count", "reset_at", "updated_at")
        VALUES (
          ${key},
          1,
          NOW() + (${windowSeconds}::int * INTERVAL '1 second'),
          NOW()
        )
        ON CONFLICT ("key") DO UPDATE
        SET
          "count" = CASE
            WHEN "rate_limit_buckets"."reset_at" <= NOW() THEN 1
            ELSE "rate_limit_buckets"."count" + 1
          END,
          "reset_at" = CASE
            WHEN "rate_limit_buckets"."reset_at" <= NOW()
              THEN NOW() + (${windowSeconds}::int * INTERVAL '1 second')
            ELSE "rate_limit_buckets"."reset_at"
          END,
          "updated_at" = NOW()
        RETURNING "count", "reset_at"
      `;
      const row = rows[0];
      if (!row) {
        return { ...this.memoryFallback.check(key), store: "memory" };
      }
      const count = Number(row.count);
      const resetTime = new Date(row.reset_at).getTime();
      if (count > this.limit) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((resetTime - nowMs) / 1000)),
          store: "db",
        };
      }
      return { allowed: true, retryAfterSeconds: 0, store: "db" };
    } catch (error) {
      logger.warn("rate_limit.db_fallback", {
        keyPrefix: key.split(":")[0] ?? "unknown",
        error: error instanceof Error ? error.message.slice(0, 120) : "db_error",
      });
      return { ...this.memoryFallback.check(key), store: "memory" };
    }
  }

  /** Test helper — clears durable + memory state. */
  async resetAll() {
    this.memoryFallback.reset();
    await prisma.rateLimitBucket.deleteMany({});
  }
}
