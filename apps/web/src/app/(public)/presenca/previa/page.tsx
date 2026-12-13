import copyPt from "../../../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { StudentAttendancePreview } from "~/features/student-attendance/student-preview";

export const metadata = {
  title: copyPt.previaAttendanceOfTheStudent,
  robots: { index: false, follow: false },
};

export default function Page(): ReactJSX.Element {
  return <StudentAttendancePreview />;
}
