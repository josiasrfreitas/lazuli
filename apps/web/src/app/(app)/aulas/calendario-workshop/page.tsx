import type { ReactElement } from "react";
import { isDevelopment } from "~/lib/env";
import { notFound } from "next/navigation";
import { requirePageAccess } from "~/lib/require-access";
import { AcademicCalendarWorkshop } from "~/features/academic-calendar/workshop";

export default async function Page(): Promise<ReactElement> {
  if (!isDevelopment) notFound();
  await requirePageAccess("/aulas/calendario-workshop");
  return <AcademicCalendarWorkshop />;
}
