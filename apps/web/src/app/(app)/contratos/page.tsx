import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";

import { ContractsPage } from "~/features/contracts/contracts-page";
import { requireRole } from "~/lib/require-role";

export const metadata: Metadata = { title: copyPt.contracts };

export default async function ContratosRoute(): Promise<ReactElement> {
  await requireRole(["ADMIN", "SYSTEM_ADMIN"]);
  return <ContractsPage />;
}
