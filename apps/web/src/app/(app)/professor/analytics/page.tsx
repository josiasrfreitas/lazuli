import copyPt from "../../../../i18n/pt";
import { TeacherAnalytics } from "~/features/teacher-workspace/analytics";
import type { ReactElement } from "react";

export const metadata = { title: copyPt.indicators };
export default function Page(): ReactElement {
  return <TeacherAnalytics />;
}
