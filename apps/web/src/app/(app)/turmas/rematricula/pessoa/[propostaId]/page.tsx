import type { Metadata } from "next";
import type { ReactElement } from "react";

import copyPt from "../../../../../../i18n/pt";
import { PersonPage } from "~/features/renewal-central/person-page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.renewalPersonTitle };
export default async function Page({
  params,
}: {
  params: Promise<{ propostaId: string }>;
}): Promise<ReactElement> {
  await requirePageAccess("/turmas/rematricula/pessoa/[propostaId]");
  const { propostaId } = await params;
  return <PersonPage id={propostaId} />;
}
