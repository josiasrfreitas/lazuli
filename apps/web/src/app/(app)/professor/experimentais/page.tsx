import type { ReactElement } from "react";
import { TeacherVisits } from "~/features/teacher-workspace/visits";

export const metadata = { title: "Experimentais e nivelamentos" };

export default function Page(): ReactElement {
  return <TeacherVisits />;
}
