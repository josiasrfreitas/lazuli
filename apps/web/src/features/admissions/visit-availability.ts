"use client";
import type { CalendarInterval } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { teacherAvailability, type TeacherAvailability } from "./visit-conflict";
import type { VisitCalendarData, VisitState, VisitValidation } from "./visit-dialog";

export type VisitAvailability = {
  /** The typed range the guidance is about, when the individual trial has one. */
  range: CalendarInterval | null;
  /** Teachers with no class then, excluding the chosen one; null while loading or not needed. */
  availability: TeacherAvailability | null;
};

function availabilityRequest(
  state: VisitState,
  validation: VisitValidation,
): {
  range: CalendarInterval | null;
  chosen: VisitState["teacher"];
  needed: boolean;
  date: string;
} {
  const range = state.kind === "INTRODUCTION" ? validation.individual : null;
  const chosen = state.teacher;
  const needed =
    Boolean(range) && (chosen ? validation.teacherConflict : !validation.selectionError);
  return { range, chosen, needed, date: range?.date ?? state.now.date };
}

/**
 * Who could teach an individual trial at the typed time. With no teacher chosen the visit
 * calendar already lists every class; with one chosen, a second read without the teacher filter
 * answers whether someone else is free.
 */
export function useVisitAvailability(
  input: { candidateId: string; previousVisitId?: string | undefined },
  {
    state,
    calendar,
    validation,
  }: { state: VisitState; calendar: VisitCalendarData; validation: VisitValidation },
): VisitAvailability {
  const { range, chosen, needed, date } = availabilityRequest(state, validation);
  const everyone = trpc.admissions.visitCalendar.useQuery(
    {
      candidateId: input.candidateId,
      ...calendar.period,
      ...(input.previousVisitId ? { previousVisitId: input.previousVisitId } : {}),
    },
    { enabled: needed && Boolean(chosen), retry: false },
  );
  const teachers = trpc.teachers.options.useQuery({ date, search: "" }, { enabled: needed });
  const meetings = (chosen ? everyone.data : calendar.query.data)?.meetings;
  if (!range || !needed || !meetings || !teachers.data) return { range, availability: null };
  const options = teachers.data
    .filter((teacher) => teacher.id !== chosen?.id)
    .map((teacher) => ({ id: teacher.id, label: teacher.name }));
  return { range, availability: teacherAvailability(range, { teachers: options, meetings }) };
}
