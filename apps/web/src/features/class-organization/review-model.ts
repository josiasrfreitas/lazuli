import copyPt from "../../i18n/pt";
import { confirmationLabels } from "./confirmation";
import type { OrganizationBoard, Placement } from "./model";
import { dateOnly } from "./shared";

type ReviewStatus = {
  label: string;
  variant: "success" | "info" | "warning" | "neutral" | "destructive";
  impliedBlocker?: string;
};

const destinationBlocker = copyPt.setTargetClass;
export function reviewBlockers(row: Pick<Placement, "blockers">): string[] {
  return [
    ...new Set(
      row.blockers.map((reason) =>
        reason === "Escolha a nova turma para continuar." ||
        reason === "Escolha uma turma planejada"
          ? destinationBlocker
          : reason,
      ),
    ),
  ];
}

export function reviewEffectiveDate(
  row: Pick<Placement, "effectiveDate">,
  board: { semester: Pick<OrganizationBoard["semester"], "startDate"> },
): string {
  return dateOnly(row.effectiveDate ?? board.semester.startDate);
}

export function reviewStatus(row: Placement, ended: boolean): ReviewStatus {
  if (row.declinedAt) return { label: copyPt.itWonTGoOn, variant: "neutral" };
  if (row.entryStatus === "CANCELLED") return { label: copyPt.reviewBond, variant: "warning" };
  if (row.classClosurePending)
    return {
      label: copyPt.classTerminated,
      variant: "warning",
      impliedBlocker: copyPt.classTerminated,
    };
  if (row.publishedAt) return { label: confirmationLabels.CONFIRMED, variant: "success" };
  if (row.exitRiskActive || row.continuity === "LEAVING")
    return { label: copyPt.dropoutRisk, variant: "warning", impliedBlocker: copyPt.dropoutRisk };
  if (ended) return { label: copyPt.noAllocation, variant: "neutral" };
  return pendingReviewStatus(row);
}

function pendingReviewStatus(row: Placement): ReviewStatus {
  if (row.continuity === "CHANGE")
    return {
      label: copyPt.waitingForAnotherClass,
      variant: "warning",
      impliedBlocker: destinationBlocker,
    };
  if (!row.planId)
    return {
      label: copyPt.youNeedToPickAClass,
      variant: "warning",
      impliedBlocker: destinationBlocker,
    };
  if (row.confirmation === "PRECONFIRMED")
    return { label: confirmationLabels.PRECONFIRMED, variant: "info" };
  if (row.blockers.length > 0)
    return {
      label:
        row.confirmation === "BLOCKED" ? confirmationLabels.BLOCKED : copyPt.linkWithImpediment,
      variant: "destructive",
    };
  return {
    label: row.mode === "ENTRY" ? copyPt.entryToConfirm : copyPt.transferToConfirm,
    variant: "neutral",
  };
}
