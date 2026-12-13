import copyPt from "../../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import type { Metadata } from "next";
import { StagesPage } from "~/features/stage-catalog/stages-page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.stages };
export default async function Page(): Promise<ReactJSX.Element> {
  await requirePageAccess("/estagios");
  return <StagesPage />;
}
