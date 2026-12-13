import copyPt from "../../i18n/pt";
import { isSignInEnabledRole, type StaffRole } from "@lazuli/auth/roles";
export const AREA_LABELS = {
  SECRETARIAT: copyPt.schoolOffice,
  MANAGEMENT: copyPt.management,
  PEDAGOGY: copyPt.academics,
  COMMERCIAL: copyPt.sales,
};
/** The access role of a staff member. "Coordenação" is provisional until the owner confirms it. */
export const ROLE_LABELS: Record<StaffRole, string> = {
  ADMIN: copyPt.administration,
  COORDINATOR: copyPt.coordination,
  TEACHER: copyPt.teacher,
  SECRETARY: copyPt.schoolOffice,
  SYSTEM_ADMIN: copyPt.systemAdministration,
};

/** The roles an editor assigns in the staff form, in display order. SYSTEM_ADMIN is never offered. */
export const ASSIGNABLE_ROLES = (Object.keys(ROLE_LABELS) as StaffRole[]).filter(
  (role) => role !== "SYSTEM_ADMIN",
);

/**
 * Whether a staff member with `role` reaches the system only through a teaching profile: a
 * teacher always does, and so does a role not yet enabled for sign-in.
 */
export function accessNeedsTeaching(role: StaffRole): boolean {
  return role === "TEACHER" || !isSignInEnabledRole(role);
}
