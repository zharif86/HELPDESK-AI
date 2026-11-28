import "server-only";

import { assertPermission } from "@/server/access/guards";
import type { Actor } from "@/server/access/types";
import { ForbiddenError } from "@/server/errors";

export type ConversationOwnerRow = {
  userId: string;
};

export function assertCanUseAi(actor: Actor) {
  assertPermission(actor, "ai.use");
}

export function assertOwnsConversation(actor: Actor, conversation: ConversationOwnerRow) {
  assertCanUseAi(actor);
  if (conversation.userId !== actor.id) {
    throw new ForbiddenError("You do not have access to this conversation.");
  }
}
