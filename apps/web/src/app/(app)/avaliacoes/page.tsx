import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { AssessmentsPage } from "~/features/assessments/assessments-page";
import { TeacherGradesPage } from "~/features/assessments/teacher/grades-page";
import { requirePageAccess } from "~/lib/require-access";
export const metadata: Metadata = { title: copyPt.grades };
export default async function AssessmentsRoute(): Promise<ReactElement> {
  const identity = await requirePageAccess("/avaliacoes");
  return identity.role === "TEACHER" ? <TeacherGradesPage /> : <AssessmentsPage />;
}
