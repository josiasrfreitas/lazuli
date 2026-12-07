import { TeacherAgenda } from "~/features/teacher-workspace/agenda";
import type { ReactElement } from "react";

export const metadata = { title: "Agenda" };

export default function Page(): ReactElement {
  return <TeacherAgenda />;
}
