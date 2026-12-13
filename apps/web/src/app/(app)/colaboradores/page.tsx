import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { EmployeesPage } from "~/features/teachers/employees-page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.staff };

export default async function EmployeesRoute(): Promise<ReactElement> {
  await requirePageAccess("/colaboradores");
  return <EmployeesPage />;
}
