import type { Metadata } from "next";
import type { ReactElement } from "react";

import { ChatElementsPage } from "~/features/chat-elements/chat-elements-page";
import { elementsCopy } from "~/features/chat-elements/copy";
import { requireRole } from "~/lib/require-role";

export const metadata: Metadata = { title: elementsCopy.title };

/**
 * Trial of the shadcn/ui AI Elements patterns for the chat spike (issue #365). Like the hand-built
 * lab beside it, it is outside the navigation and reached by URL only.
 */
export default async function ChatElementsRoute(): Promise<ReactElement> {
  const identity = await requireRole(["SYSTEM_ADMIN", "ADMIN", "TEACHER", "SECRETARY", "FINANCE"]);
  // The conversation is stored in the tab per signed-in person, keyed by this id.
  return <ChatElementsPage personId={identity.id} />;
}
