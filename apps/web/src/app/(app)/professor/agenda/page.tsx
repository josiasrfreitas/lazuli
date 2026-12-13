import copyPt from "../../../../i18n/pt";
import { TeacherAgenda } from "~/features/teacher-workspace/agenda";
import type { ReactElement } from "react";

export const metadata = { title: copyPt.schedule };

export default function Page(): ReactElement {
  return <TeacherAgenda />;
}
