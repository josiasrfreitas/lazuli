import { compatible, type PendingGroup } from "~/features/class-formation/model";
import type { ClassPlan, OrganizationBoard, Placement } from "~/features/class-formation/shared";

export type OrganizationAction =
  | { kind: "riskLimit" | "resetFormation" }
  | { kind: "postpone"; plan: ClassPlan }
  | { kind: "plan"; plan?: ClassPlan; group?: PendingGroup }
  | { kind: "placement"; studentId: string; row?: Placement; planId?: string }
  | { kind: "placementDate"; row: Placement }
  | { kind: "move" | "decline"; rows: Placement[]; planId?: string }
  | { kind: "continuity"; row: Placement }
  | { kind: "planStatus"; plan: ClassPlan; open: boolean }
  | { kind: "history" | "withdraw"; row: Placement }
  | { kind: "findStudent" };
export const rowsFor = (board: OrganizationBoard, planId: string): Placement[] =>
  board.placements.filter(
    (row) =>
      row.planId === planId && !row.declinedAt && (row.publishedAt || row.continuity !== "CHANGE"),
  );
export function suggestedPlans(row: Placement, board: OrganizationBoard): ClassPlan[] {
  return board.plans
    .filter((plan) => compatible(row, plan))
    .toSorted(
      (left, right) =>
        Number(right.scheduleType === "PERSONALIZED") -
          Number(left.scheduleType === "PERSONALIZED") ||
        Number(right.sourceClassId === row.sourceClassId) -
          Number(left.sourceClassId === row.sourceClassId),
    );
}
