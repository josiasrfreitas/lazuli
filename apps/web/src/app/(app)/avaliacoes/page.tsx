import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { AssessmentsPage } from "~/features/assessments/assessments-page";
import { TeacherGradesPage } from "~/features/assessments/teacher/grades-page";
import { requireRole } from "~/lib/require-role";
export const metadata: Metadata = { title: copyPt.grades };
export default async function AssessmentsRoute(): Promise<ReactElement> {
  const identity = await requireRole(["TEACHER", "ADMIN", "SYSTEM_ADMIN"]);
  return identity.role === "TEACHER" ? <TeacherGradesPage /> : <AssessmentsPage />;
}
