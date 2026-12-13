import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { AdmissionsPage } from "~/features/admissions/admissions-page";
import { requirePageAccess } from "~/lib/require-access";
export const metadata: Metadata = { title: copyPt.leads };
export default async function AdmissionsRoute(): Promise<ReactElement> {
  await requirePageAccess("/interessados");
  return <AdmissionsPage />;
}
