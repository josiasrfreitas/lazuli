import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { dateOnly, type ClassPlan, type OrganizationBoard, type Placement } from "./shared";

/** Who waits for a class on one stage. */
export type PendingGroup = {
  stageId: string;
  stageCode: string;
  rows: Placement[];
  leads: OrganizationBoard["waitingLeads"];
};
export const stageLabel = (code: string | null | undefined): string =>
  code ? formatMessage(copyPt.formatLevel, code) : copyPt.stageTbd;
export function compatible(row: Placement, plan: ClassPlan): boolean {
  if (
    row.continuity === "CHANGE" &&
    (row.planId === plan.id ||
      (row.sourceClassId &&
        (row.sourceClassId === plan.classId || row.sourceClassId === plan.sourceClassId)))
  )
    return false;
  return (
    plan.active && (plan.scheduleType === "PERSONALIZED" || plan.sharedStageId === row.stageId)
  );
}

export function reviewEffectiveDate(
  row: Pick<Placement, "effectiveDate">,
  board: { semester: Pick<OrganizationBoard["semester"], "startDate"> },
): string {
  return dateOnly(row.effectiveDate ?? board.semester.startDate);
}
