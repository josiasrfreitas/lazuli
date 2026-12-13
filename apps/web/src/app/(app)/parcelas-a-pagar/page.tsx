import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";

import { PayablesPage } from "~/features/expenses/pages";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.payables };

export default async function PayablesPageRoute(): Promise<ReactElement> {
  await requirePageAccess("/parcelas-a-pagar");
  return <PayablesPage />;
}
