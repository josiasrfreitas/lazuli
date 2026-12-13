import type { Metadata } from "next";
import type { ReactElement } from "react";

import { ChatElementsPage } from "~/features/chat-elements/chat-elements-page";
import { elementsCopy } from "~/features/chat-elements/copy";
import { requireRole } from "~/lib/require-role";

export const metadata: Metadata = { title: elementsCopy.title };

/**
 * Trial of the shadcn/ui AI Elements patterns for the chat spike (issue #365). Like the hand-built
 * lab beside it, it is outside the navigation and reached by URL only, by SYSTEM_ADMIN only.
 */
export default async function ChatElementsRoute(): Promise<ReactElement> {
  await requireRole(["SYSTEM_ADMIN"]);
  return <ChatElementsPage />;
}
