import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactElement } from "react";

import { requirePageAccess } from "~/lib/require-access";

import copyPt from "../../../../i18n/pt";

export const metadata: Metadata = { title: copyPt.assistantName };

/** The chat's settings moved to Ajustes; the laboratory that held them is gone. */
export default async function Page(): Promise<ReactElement> {
  await requirePageAccess("/laboratorio/chat-elements");
  redirect("/ajustes?secao=lapis");
}
