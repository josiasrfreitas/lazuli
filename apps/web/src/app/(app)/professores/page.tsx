import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { TeachersPage } from "~/features/teachers/teachers-page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.teachers };

export default async function TeachersRoute(): Promise<ReactElement> {
  await requirePageAccess("/professores");
  return <TeachersPage />;
}
