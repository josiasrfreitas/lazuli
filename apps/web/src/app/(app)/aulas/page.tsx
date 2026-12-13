import copyPt from "../../../i18n/pt";
import { AcademicCalendar } from "~/features/academic-calendar/calendar";
import type { JSX as ReactJSX } from "react";
import type { Metadata } from "next";
import { ClassAgenda, type InitialAgendaData } from "~/features/class-records/agenda";
import { monday, schoolToday, shiftDate } from "~/features/class-records/calendar-model";
import { requirePageAccess } from "~/lib/require-access";
import { isAdministrativeRole } from "~/lib/access";
import { createPageCaller } from "~/lib/page-caller";
const LAST_WEEKDAY_OFFSET = 6;
export const metadata: Metadata = { title: copyPt.schedule };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactJSX.Element> {
  const identity = await requirePageAccess("/aulas");
  const teacherView = identity.role === "TEACHER";
  const admin = isAdministrativeRole(identity.role);
  const params = await searchParams;
  if (admin && params.visao === "academico") return <AcademicCalendar />;
  if (Object.keys(params).length > 0)
    return <ClassAgenda teacherView={teacherView} admin={admin} />;

  const today = schoolToday();
  const from = monday(today);
  const to = shiftDate(from, LAST_WEEKDAY_OFFSET);
  const caller = await createPageCaller(identity.email);
  const [lessons, appointments, experiments] = await Promise.all([
    caller.classRecords.list({ from, to }).then(
      (data) => ({ data, updatedAt: Date.now() }),
      (): undefined => undefined,
    ),
    caller.appointments.list({ from, through: to }).then(
      (data) => ({ data, updatedAt: Date.now() }),
      (): undefined => undefined,
    ),
    caller.classRecords.experimentalSessions({ from, to }).then(
      (data) => ({ data, updatedAt: Date.now() }),
      (): undefined => undefined,
    ),
  ]);
  const initial: InitialAgendaData = {
    today,
    ...(lessons ? { lessons } : {}),
    ...(appointments ? { appointments } : {}),
    ...(experiments ? { experiments } : {}),
  };
  return <ClassAgenda teacherView={teacherView} admin={admin} initial={initial} />;
}
