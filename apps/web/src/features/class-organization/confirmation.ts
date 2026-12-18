import copyPt from "../../i18n/pt";
import type { Placement } from "~/features/class-formation/shared";

export const responseLabels = {
  UNDECIDED: copyPt.noSignOfImpediment,
  STAY: copyPt.noSignOfImpediment,
  CHANGE: copyPt.heAskedForAnotherClass,
  LEAVING: copyPt.dropoutRisk,
} as const;

export const confirmationLabels = {
  BLOCKED: copyPt.continuityBlocked,
  CONFIRMED: copyPt.confirmedInClass,
  PRECONFIRMED: copyPt.preConfirmed,
  PENDING: copyPt.inTraining,
  CHANGING: copyPt.classSwapping,
  LEAVING: copyPt.dropoutRisk,
} as const;
export const confirmationVariants = {
  BLOCKED: "destructive",
  CONFIRMED: "success",
  PRECONFIRMED: "info",
  PENDING: "warning",
  CHANGING: "warning",
  LEAVING: "warning",
} as const;
export function isReadyForAllocation(row: Placement): boolean {
  return Boolean(
    row.planId &&
    !row.publishedAt &&
    !row.declinedAt &&
    row.continuity !== "CHANGE" &&
    row.continuity !== "LEAVING" &&
    row.blockers.length === 0,
  );
}
export { planMetrics } from "@lazuli/domain";
