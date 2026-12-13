import { financePendingKinds, type StudentListInput } from "@lazuli/validators";

/** Scholarship and pending filters can reveal a contract even without the finance column. */
export function selectsByFinance(
  filters: Pick<StudentListInput, "pending" | "scholarship">,
): boolean {
  return Boolean(
    filters.scholarship?.length ||
    filters.pending?.some((kind) => financePendingKinds.includes(kind)),
  );
}
