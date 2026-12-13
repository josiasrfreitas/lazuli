import copyPt from "../../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { requirePageAccess } from "~/lib/require-access";
import { StudentPage } from "~/features/students/profile/student-page";

export const metadata: Metadata = { title: copyPt.studentProfile };

export default async function StudentRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactElement> {
  await requirePageAccess("/alunos/[id]");
  const { id } = await params;
  return <StudentPage id={id} />;
}
