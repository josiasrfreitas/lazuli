import copyPt from "../../../../i18n/pt";
import type { ReactElement } from "react";
import type { Metadata } from "next";
import { ClassOrganizationPage } from "~/features/class-organization/page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.classSetup };
export default async function Page(): Promise<ReactElement> {
  await requirePageAccess("/turmas/formacao");
  return <ClassOrganizationPage />;
}
