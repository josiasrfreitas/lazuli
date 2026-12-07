import { TeacherAnalytics } from "~/features/teacher-workspace/analytics";
import type { ReactElement } from "react";

export const metadata = { title: "Indicadores" };
export default function Page(): ReactElement {
  return <TeacherAnalytics />;
}
