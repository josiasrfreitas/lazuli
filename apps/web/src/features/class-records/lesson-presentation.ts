import copyPt from "../../i18n/pt";
import { pptTeacherLabel } from "~/lib/format";
import { visitLabels } from "~/features/admissions/labels";
import { purposes, appointmentStatus } from "~/features/appointments/shared";
import { stageIdentity, lessonStates, type CalendarLesson } from "./calendar-model";

export const EVENT_LABELS = {
  REGULAR: "Regular",
  PERSONALIZED: "PPT",
  VIP: "VIP",
  EXPERIMENTAL: "Experimental",
  APPOINTMENT: copyPt.service,
} as const;

export function primaryEventType(lesson: CalendarLesson): keyof typeof EVENT_LABELS {
  if (lesson.experimental)
    return lesson.experimental.kind === "PLACEMENT" ? "APPOINTMENT" : "EXPERIMENTAL";
  if (lesson.appointment) return "APPOINTMENT";
  return lesson.scheduleType;
}

export function lessonFormatLabel(lesson: CalendarLesson): string | null {
  const format = lesson.experimental?.format ?? lesson.appointment?.format ?? lesson.format;
  if (!format) return null;
  return format === "ONLINE" ? copyPt.online : copyPt.inPerson;
}

export function lessonStatus(lesson: CalendarLesson): string {
  if (lesson.experimental)
    return lesson.experimental.overdue ? copyPt.logging : visitLabels[lesson.experimental.status];
  if (lesson.appointment)
    return lesson.appointment.overdue
      ? copyPt.logging
      : appointmentStatus(lesson.appointment.status, Boolean(lesson.appointment.rescheduledToId));
  if (lesson.attendanceOnly && lesson.state !== "CANCELLED") return copyPt.registeredAttendance2;
  return lessonStates[lesson.state];
}
type LessonDisplay = {
  id: string | undefined;
  title: string;
  context: string;
  status: string;
  kind: string;
  modality: string;
};

export function lessonCardIdentity(lesson: CalendarLesson): { title: string; context: string } {
  if (lesson.experimental)
    return {
      title: lesson.experimental.candidate.fullName,
      context:
        lesson.experimental.kind === "PLACEMENT" ? copyPt.placementTest : copyPt.individualTrial,
    };
  if (lesson.appointment)
    return {
      title: lesson.appointment.student.name,
      context: purposes[lesson.appointment.purpose],
    };
  if (lesson.scheduleType === "PERSONALIZED") {
    return {
      title: pptTeacherLabel(lesson.teacher),
      context: lesson.stageName ? stageIdentity(lesson).stage : lesson.className,
    };
  }
  if (!lesson.stageName) return { title: lesson.className, context: "" };
  return { title: stageIdentity(lesson).stage, context: lesson.className };
}

/** The weekly column and the time line already identify the recurring slot. */
export function compactClassCode(code: string): string {
  return (
    code.replace(
      /-(?:SEG|TER|QUA|QUI|SEX|S[AÁ]B|DOM)(?:\/(?:SEG|TER|QUA|QUI|SEX|S[AÁ]B|DOM))*-\d{1,2}:\d{2}$/iu,
      "",
    ) || code
  );
}

export function lessonDisplay(lesson: CalendarLesson): LessonDisplay {
  const identity = lessonCardIdentity(lesson);
  const eventType = primaryEventType(lesson);
  const display = { ...identity, status: lessonStatus(lesson), kind: EVENT_LABELS[eventType] };
  if (lesson.experimental)
    return {
      ...display,
      id: `experimental-cell-${lesson.experimental.id}`,
      context: lesson.experimental.kind === "PLACEMENT" ? identity.context : copyPt.individual,
      modality: eventType,
    };
  return {
    ...display,
    id: lesson.appointment ? `appointment-cell-${lesson.appointment.id}` : undefined,
    modality: eventType,
  };
}
