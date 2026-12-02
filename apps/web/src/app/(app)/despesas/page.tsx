import type { Metadata } from "next";
import type { ReactElement } from "react";

import { ExpensesPage } from "~/features/expenses/pages";
import { requireRole } from "~/lib/require-role";

export const metadata: Metadata = { title: "Despesas" };

export default async function ExpensesPageRoute(): Promise<ReactElement> {
  await requireRole(["ADMIN", "SYSTEM_ADMIN"]);
  return <ExpensesPage />;
}
