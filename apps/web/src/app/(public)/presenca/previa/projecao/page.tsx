import copyPt from "../../../../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { AttendanceProjectionPreview } from "~/features/student-attendance/projection-preview";

export const metadata = { title: copyPt.previaProjectionOfQr };

export default function Page(): ReactJSX.Element {
  return <AttendanceProjectionPreview />;
}
