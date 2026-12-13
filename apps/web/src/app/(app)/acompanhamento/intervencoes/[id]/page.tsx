import type { ReactElement } from "react";
import { InterventionDetail } from "~/features/pedagogical-follow-up/intervention-detail";
import { requirePageAccess } from "~/lib/require-access";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactElement> {
  await requirePageAccess("/acompanhamento/intervencoes/[id]");
  const { id } = await params;
  return <InterventionDetail id={id} />;
}
