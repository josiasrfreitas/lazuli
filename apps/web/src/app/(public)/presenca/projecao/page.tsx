import copyPt from "../../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { AttendanceProjectionPage } from "~/features/student-attendance/projection-page";
export const metadata: Metadata = { title: copyPt.projectionOfAttendance, referrer: "no-referrer" };
export default function Page(): ReactElement {
  return <AttendanceProjectionPage />;
}
