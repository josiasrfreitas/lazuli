import type { Metadata } from "next";
import type { ReactElement } from "react";

import copyPt from "../../../../i18n/pt";
import { CentralPage } from "~/features/renewal-central/central-page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.reEnrollment };
export default async function Page(): Promise<ReactElement> {
  await requirePageAccess("/turmas/rematricula");
  return <CentralPage />;
}
