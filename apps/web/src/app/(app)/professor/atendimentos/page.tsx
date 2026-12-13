import copyPt from "../../../../i18n/pt";
import type { ReactElement } from "react";
import { TeacherAppointments } from "~/features/teacher-workspace/appointments";

export const metadata = { title: copyPt.myAppointments };

export default function Page(): ReactElement {
  return <TeacherAppointments />;
}
