import copyPt from "../../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { ClassGradeEntryPage } from "~/features/assessments/teacher/batch-entry-page";
import { requirePageAccess } from "~/lib/require-access";
export const metadata: Metadata = { title: copyPt.releaseGrades };
export default async function ClassGradeEntryRoute(): Promise<ReactElement> {
  await requirePageAccess("/avaliacoes/lancar");
  return <ClassGradeEntryPage />;
}
