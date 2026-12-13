import copyPt from "../../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { TeacherPage } from "~/features/teachers/teacher-page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.teacherDetails };

export default async function TeacherRoute({ params }: TeacherRouteInput): Promise<ReactElement> {
  await requirePageAccess("/professores/[id]");
  const { id } = await params;
  return <TeacherPage id={id} />;
}

type TeacherRouteInput = { params: Promise<{ id: string }> };
