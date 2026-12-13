import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { TeachersPage } from "~/features/teachers/teachers-page";
import { requirePageAccess } from "~/lib/require-access";
import { hasCapabilities } from "@lazuli/auth/capabilities";
import { TeacherDirectoryPage } from "~/features/teachers/teacher-directory";
import { TEACHER_RECORD } from "~/lib/page-access";

export const metadata: Metadata = { title: copyPt.teachers };

export default async function TeachersRoute(): Promise<ReactElement> {
  const identity = await requirePageAccess("/professores");
  // Without the teacher record the page lists only names, classes and schedule.
  return hasCapabilities(identity.role, TEACHER_RECORD) ? (
    <TeachersPage />
  ) : (
    <TeacherDirectoryPage />
  );
}
