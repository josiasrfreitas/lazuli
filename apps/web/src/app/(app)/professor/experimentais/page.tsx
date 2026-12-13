import copyPt from "../../../../i18n/pt";
import type { ReactElement } from "react";
import { TeacherVisits } from "~/features/teacher-workspace/visits";

export const metadata = { title: copyPt.trialLessonsAndPlacementTests };

export default function Page(): ReactElement {
  return <TeacherVisits />;
}
