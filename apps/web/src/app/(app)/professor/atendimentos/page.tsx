import type { ReactElement } from "react";
import { TeacherAppointments } from "~/features/teacher-workspace/appointments";

export const metadata = { title: "Meus atendimentos" };

export default function Page(): ReactElement {
  return <TeacherAppointments />;
}
