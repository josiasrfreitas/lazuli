import type { Metadata } from "next";
import type { ReactElement } from "react";

import { ChatLabPage } from "~/features/chat-lab/chat-lab-page";
import { labCopy } from "~/features/chat-lab/copy";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: labCopy.title };

/**
 * Test harness for the chat spike (issue #365, phase 2). Deliberately outside the navigation, the
 * command palette and the breadcrumb: it is reached by URL only, by SYSTEM_ADMIN only.
 */
export default async function ChatLabRoute(): Promise<ReactElement> {
  await requirePageAccess("/laboratorio/chat");
  return <ChatLabPage />;
}
