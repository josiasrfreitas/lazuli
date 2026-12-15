"use client";
import type { RouterOutputs } from "@lazuli/api";
import { trpc, type QueryResult } from "~/lib/trpc";

type Teachers = RouterOutputs["teachers"];
const OPTIONS = { staleTime: 60_000, refetchOnWindowFocus: false } as const;

/** The reads of the record. Sections share them, so changing section does not ask again. */
export const useTeacherMetrics = (id: string): QueryResult<Teachers["metrics"]> =>
  trpc.teachers.metrics.useQuery({ id }, OPTIONS);
export const useTeacherNextLessons = (id: string): QueryResult<Teachers["nextLessons"]> =>
  trpc.teachers.nextLessons.useQuery({ id }, OPTIONS);
export const useTeacherAgenda = (id: string): QueryResult<Teachers["agenda"]> =>
  trpc.teachers.agenda.useQuery({ id }, OPTIONS);
export const useTeacherMonthlyHours = (id: string): QueryResult<Teachers["monthlyHours"]> =>
  trpc.teachers.monthlyHours.useQuery({ id }, OPTIONS);
