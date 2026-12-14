const CIVIL_DAY_MILLISECONDS = 86_400_000;
export const MATERIAL_REMINDER_DAYS = 60;

/** Only the final sixty civil days of an academic plan call for attention. */
export function materialReminderState(date: string | null, asOf: string): "soon" | "due" | null {
  if (!date) return null;
  const days =
    (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${asOf}T00:00:00Z`)) / CIVIL_DAY_MILLISECONDS;
  if (days <= 0) return "due";
  return days <= MATERIAL_REMINDER_DAYS ? "soon" : null;
}

/**
 * Asks for the next book unless it was already sold. Callers pass every sold stage, paid or still
 * awaiting payment: an open receivable is not acquisition, but selling the book again would charge
 * it twice.
 */
export function stageMaterialAttention(input: {
  asOf: string;
  plannedEndOn: string | null;
  currentStageId: string;
  nextStageId: string | null;
  /** Stages already sold, paid or not. */
  acquiredStageIds: readonly string[];
}): { timing: "soon" | "due"; stagePending: boolean } | null {
  const timing = materialReminderState(input.plannedEndOn, input.asOf);
  if (!timing || input.nextStageId === input.currentStageId) return null;
  if (input.nextStageId && input.acquiredStageIds.includes(input.nextStageId)) return null;
  return { timing, stagePending: input.nextStageId === null };
}

export type MaterialSaleInstallment = {
  amountCents: number;
  waived: boolean;
  /** Payments allocated to the installment, net of their reversals. */
  netPaidCents: number;
};

/**
 * A receivable only plans a payment; the book counts as acquired once money arrives. A sale is
 * paid when any installment received a net payment, or when nothing is left to collect: every
 * installment is waived or the book cost nothing (full scholarship). A full reversal undoes it.
 */
export function materialSalePaid(installments: readonly MaterialSaleInstallment[]): boolean {
  if (installments.some((line) => line.netPaidCents > 0)) return true;
  return installments.every((line) => line.waived || line.amountCents <= 0);
}
