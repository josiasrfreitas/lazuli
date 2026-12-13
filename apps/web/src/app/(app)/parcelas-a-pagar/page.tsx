import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";

import { PayablesPage } from "~/features/expenses/pages";
import { requireRole } from "~/lib/require-role";

export const metadata: Metadata = { title: copyPt.payables };

export default async function PayablesPageRoute(): Promise<ReactElement> {
  await requireRole(["ADMIN", "SYSTEM_ADMIN"]);
  return <PayablesPage />;
}
