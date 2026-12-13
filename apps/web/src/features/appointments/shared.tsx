import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import type { RouterOutputs } from "@lazuli/api";
import type { AppointmentSnapshot } from "@lazuli/validators";
import { Badge } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";

export type Appointment = RouterOutputs["appointments"]["detail"];
export type Absence = RouterOutputs["appointments"]["student"]["absences"][number];
export const purposes = {
  MAKEUP: copyPt.missingMakeupLesson,
  PPT_COMPLEMENT: copyPt.pptAddOn,
  REINFORCEMENT: copyPt.tutoring,
  ASSESSMENT: copyPt.assessment,
} as const;
export const statuses = {
  SCHEDULED: copyPt.scheduled,
  ATTENDED: copyPt.completed2,
  NO_SHOW: copyPt.noShow,
  CANCELLED: copyPt.cancelled,
} as const;
export function appointmentStatus(
  status: AppointmentSnapshot["status"],
  rescheduled = false,
): string {
  return status === "CANCELLED" && rescheduled ? copyPt.rescheduled : statuses[status];
}
export function today(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
export function AppointmentBadge({
  status,
  overdue = false,
  rescheduled = false,
}: {
  rescheduled?: boolean;
  status: AppointmentSnapshot["status"];
  overdue?: boolean;
}): ReactJSX.Element {
  if (status === "CANCELLED" && rescheduled)
    return <Badge variant="info">{copyPt.rescheduled}</Badge>;
  let variant: "success" | "destructive" | "warning" | "info" = "info";
  if (status === "ATTENDED") variant = "success";
  else if (status === "CANCELLED") variant = "destructive";
  else if (status === "NO_SHOW" || overdue) variant = "warning";
  return (
    <Badge variant={variant}>
      {overdue ? copyPt.logging : appointmentStatus(status, rescheduled)}
    </Badge>
  );
}
export function useAppointmentRefresh() {
  const utils = trpc.useUtils();
  return async () => {
    await Promise.all([
      utils.appointments.invalidate(),
      utils.planning.invalidate(),
      utils.dashboard.invalidate(),
      utils.teacherWorkspace.invalidate(),
      utils.teachers.invalidate(),
      utils.students.invalidate(),
      utils.attendance.invalidate(),
      utils.classes.invalidate(),
      utils.classRecords.invalidate(),
      utils.activity.invalidate(),
    ]);
  };
}
