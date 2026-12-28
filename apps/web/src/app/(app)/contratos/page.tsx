import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";

import { ContractsPage } from "~/features/contracts/contracts-page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.enrollments };

export default async function ContratosRoute(): Promise<ReactElement> {
  await requirePageAccess("/contratos");
  return <ContractsPage />;
}
