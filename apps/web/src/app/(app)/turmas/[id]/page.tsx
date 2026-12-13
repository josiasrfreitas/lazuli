import copyPt from "../../../../i18n/pt";
import { requirePageAccess } from "~/lib/require-access";
import { TeacherClass } from "~/features/teacher-workspace/classes";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { ClassPage } from "~/features/classes/class-page";

export const metadata: Metadata = { title: copyPt.classDetails };

export default async function TurmaRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const identity = await requirePageAccess("/turmas/[id]");
  const { id } = await params;
  if (identity.role === "TEACHER") return <TeacherClass id={id} defaultSection="planejamento" />;
  return <ClassPage id={id} />;
}
