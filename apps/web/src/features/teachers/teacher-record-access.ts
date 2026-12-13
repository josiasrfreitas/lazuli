import { PAGE_ACCESS } from "~/lib/page-access";
import { useStaffAccess } from "~/lib/staff-access-context";

/** Whether the signed-in profile may open a teacher's record (registration and metrics). */
export function useTeacherRecordAccess(): boolean {
  return useStaffAccess().allows(PAGE_ACCESS["/professores/[id]"]);
}
