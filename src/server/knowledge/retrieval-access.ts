import "server-only";

import { assertPermission } from "@/server/access/guards";
import type { Actor } from "@/server/access/types";
import { ForbiddenError } from "@/server/errors";

/**
 * Access model for Knowledge Base retrieval indexing (Phase 3C readiness).
 *
 * - `user`: interactive/admin callers must hold `knowledge.read` (managers/admins).
 * - `system_job`: non-interactive reindex/embed jobs must present
 *   `KNOWLEDGE_INDEX_JOB_SECRET` matching the server environment.
 *
 * Neither mode may be exposed as a public Server Action that accepts arbitrary
 * secrets from the browser. System jobs run only on the server with env config.
 */
export type RetrievalIndexCaller =
  | { kind: "user"; actor: Actor }
  | { kind: "system_job"; secret: string };

export function assertRetrievalIndexAccess(caller: RetrievalIndexCaller) {
  if (caller.kind === "user") {
    assertPermission(caller.actor, "knowledge.read");
    return;
  }
  if (caller.kind === "system_job") {
    const expected = process.env.KNOWLEDGE_INDEX_JOB_SECRET?.trim() ?? "";
    if (expected.length < 16) {
      throw new ForbiddenError("Knowledge index job is not configured.");
    }
    if (caller.secret !== expected) {
      throw new ForbiddenError("Knowledge index job is not authorised.");
    }
    return;
  }
  throw new ForbiddenError();
}
