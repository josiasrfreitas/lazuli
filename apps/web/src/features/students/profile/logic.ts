import type { RouterOutputs } from "@lazuli/api";
import { trpc, type QueryResult } from "~/lib/trpc";
import { needsStudentPedagogy, needsStudentFinanceSummary } from "./query-policy";
export type StudentProfile = RouterOutputs["students"]["byId"];
export type StudentPedagogy = RouterOutputs["students"]["pedagogy"];
export type StudentEnrollment = StudentPedagogy["enrollments"][number];

export function useStudentProfile(id: string): QueryResult<StudentProfile> {
  return trpc.students.byId.useQuery({ id }, { retry: false, staleTime: 0 });
}
export function useStudentPedagogy(id: string, enabled = true): QueryResult<StudentPedagogy> {
  return trpc.students.pedagogy.useQuery({ id }, { enabled, retry: false, staleTime: 0 });
}

export function useStudentSectionData(
  id: string,
  {
    section,
    canViewFinance,
    contractOpen,
  }: {
    section: string;
    /** Whether the profile sees the student's contracts and receivables. */
    canViewFinance: boolean;
    /** The contract opens over any section and reads the same summary. */
    contractOpen: boolean;
  },
): {
  pedagogy: QueryResult<StudentPedagogy>;
  finance: QueryResult<RouterOutputs["finance"]["studentSummary"]>;
  hasPpt: boolean;
} {
  const pedagogy = useStudentPedagogy(id, needsStudentPedagogy(section));
  // The follow-up desk mounts after the enrollment is known. Reading its records in the same
  // request spares the section a second round of loading.
  const followUp = { studentId: id, search: "", page: 1 };
  trpc.occurrences.list.useQuery(followUp, { enabled: section === "pedagogico" });
  trpc.interventions.list.useQuery(followUp, { enabled: section === "pedagogico" });
  const hasPpt = Boolean(
    pedagogy.data?.enrollments.some((row) => row.class.scheduleType === "PERSONALIZED"),
  );
  const finance = trpc.finance.studentSummary.useQuery(
    { studentId: id },
    {
      enabled:
        canViewFinance &&
        (contractOpen ||
          needsStudentFinanceSummary(section, {
            ready: Boolean(pedagogy.data),
            hasPersonalizedEnrollment: hasPpt,
          })),
    },
  );
  return { pedagogy, finance, hasPpt };
}
