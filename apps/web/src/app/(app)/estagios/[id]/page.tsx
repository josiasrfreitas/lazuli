import copyPt from "../../../../i18n/pt";
import type { Metadata } from "next";
import { StageEditor } from "~/features/stage-catalog/detail";
import { requirePageAccess } from "~/lib/require-access";
export const metadata: Metadata = { title: copyPt.stageEditor };
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.JSX.Element> {
  await requirePageAccess("/estagios/[id]");
  const { id } = await params;
  return <StageEditor id={id} />;
}
