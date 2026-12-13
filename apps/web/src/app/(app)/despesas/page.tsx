import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";

import { ExpensesPage } from "~/features/expenses/pages";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.expenses };

export default async function ExpensesPageRoute(): Promise<ReactElement> {
  await requirePageAccess("/despesas");
  return <ExpensesPage />;
}
