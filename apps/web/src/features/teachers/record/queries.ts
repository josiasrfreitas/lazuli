"use client";
import type { RouterOutputs } from "@lazuli/api";
import { trpc, type QueryResult } from "~/lib/trpc";

type Teachers = RouterOutputs["teachers"];
const OPTIONS = { staleTime: 60_000, refetchOnWindowFocus: false } as const;

const CLASS_FACTS = ["lessons", "presence", "calendar", "phases"];

/**
 * While a deploy replaces the API, the earlier one may still answer without these fields. The whole
 * answer then fails, as an unavailable reading that can be tried again: an absent field must not
 * look like "nothing pending" or zero. Stable, so the query does not run it on every render.
 */
function currentMetrics(answer: Teachers["metrics"]): Teachers["metrics"] {
  const complete =
    Object.hasOwn(answer, "attention") &&
    answer.classes.every((row) => CLASS_FACTS.every((fact) => Object.hasOwn(row, fact)));
  if (!complete) throw new Error("teachers.metrics answered in the earlier format");
  return answer;
}

/** The reads of the record. Sections share them, so changing section does not ask again. */
export const useTeacherMetrics = (id: string): QueryResult<Teachers["metrics"]> =>
  trpc.teachers.metrics.useQuery({ id }, { ...OPTIONS, select: currentMetrics });
export const useTeacherNextLessons = (id: string): QueryResult<Teachers["nextLessons"]> =>
  trpc.teachers.nextLessons.useQuery({ id }, OPTIONS);
export const useTeacherAgenda = (id: string): QueryResult<Teachers["agenda"]> =>
  trpc.teachers.agenda.useQuery({ id }, OPTIONS);
export const useTeacherMonthlyHours = (id: string): QueryResult<Teachers["monthlyHours"]> =>
  trpc.teachers.monthlyHours.useQuery({ id }, OPTIONS);
