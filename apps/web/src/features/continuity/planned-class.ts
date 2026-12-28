"use client";
import { trpc } from "~/lib/trpc";
import { placementHref } from "./class-links";

type PlannedClass = { name: string; href: string };

/** The class the formation holds for a student, not published yet; undefined until it is known. */
export function usePlannedClass(
  studentId: string,
  { enabled = true }: { enabled?: boolean } = {},
): PlannedClass | null | undefined {
  const { data, isError } = trpc.semesterOrganization.studentIntent.useQuery(
    { studentId },
    { enabled },
  );
  if (!data) return isError ? null : undefined;
  const open = data.find(
    ({ placement }) => placement.plan && !placement.declinedAt && !placement.publishedAt,
  );
  if (!open?.placement.plan) return null;
  return {
    name: open.placement.plan.name,
    href: placementHref({ id: open.placement.id, semesterId: open.semester.id }),
  };
}
