import type { ReactElement } from "react";
import { OccurrenceDetail } from "~/features/pedagogical-follow-up/occurrence-detail";
import { requirePageAccess } from "~/lib/require-access";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactElement> {
  await requirePageAccess("/acompanhamento/ocorrencias/[id]");
  const { id } = await params;
  return <OccurrenceDetail id={id} />;
}
