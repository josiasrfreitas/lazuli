import { useStaffAccess } from "~/lib/staff-access-context";

/**
 * Whether the profile may run the student intake. It saves through `students.enrollNew` and
 * `students.resumeIntake`, which can create the contract and so require contracts and
 * receivables even when the contract is left for later. Without them, the entry points to the
 * intake are absent and the pending registration stays visible for whoever holds them.
 */
export function useIntakeAvailable(): boolean {
  return useStaffAccess().can("contracts-receivables");
}
