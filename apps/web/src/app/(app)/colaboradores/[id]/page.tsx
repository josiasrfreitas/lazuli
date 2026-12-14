import copyPt from "../../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { EmployeePage } from "~/features/teachers/employee-page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.membershipOfTheEmployee };

export default async function EmployeeRoute({ params }: EmployeeRouteInput): Promise<ReactElement> {
  await requirePageAccess("/colaboradores/[id]");
  const { id } = await params;
  return <EmployeePage id={id} />;
}

type EmployeeRouteInput = { params: Promise<{ id: string }> };
