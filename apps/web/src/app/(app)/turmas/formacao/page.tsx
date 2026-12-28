import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactElement } from "react";

import copyPt from "../../../../i18n/pt";
import { formationUrl, isOldFormationAddress } from "~/features/class-formation/links";
import { CentralPage } from "~/features/renewal-central/central-page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.classSetup };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  await requirePageAccess("/turmas/formacao");
  const values = await searchParams;
  if (isOldFormationAddress(values)) redirect(formationUrl(values));
  return <CentralPage />;
}
