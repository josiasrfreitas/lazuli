import { settlementLine, type SettlementItem } from "./settlement-data.js";
import { CORRECTION_REASONS } from "./settlement-history.js";
import type { FinanceDatabase } from "./shared.js";

type Clock = { today: string; now: Date };
type Adjustment = SettlementItem["adjustments"][number];

/** Contractual interest already on the books, and what the current terms support instead. */
export type InterestCorrection = {
  adjustmentIds: string[];
  beforeCents: number;
  afterCents: number;
};

const isInterest = (row: Adjustment): boolean => row.type === "INTEREST" && !row.chargeOnly;
/** Interest taken back by a backdated payment belongs with the interest it corrects. */
const isPosted = (row: Adjustment): boolean =>
  isInterest(row) || (row.type === "CORRECTION" && row.reason === CORRECTION_REASONS.interest);
const sum = (rows: Adjustment[]): number => rows.reduce((total, row) => total + row.amountCents, 0);

/** Interest the terms produce up to today, whatever was already posted. */
function accruedInterest(item: SettlementItem, { today, now }: Clock): number {
  const posted = item.adjustments.filter((row) => isPosted(row));
  const first = posted.find((row) => isInterest(row));
  // The same cents as a plain charge keep the balance and leave all interest to be calculated.
  const neutral = first && {
    ...first,
    amountCents: sum(posted),
    chargeOnly: true,
    effectiveDate: new Date(today),
    createdAt: now,
  };
  const others = item.adjustments.filter((row) => !isPosted(row));
  const adjustments = neutral ? [...others, neutral] : others;
  return settlementLine({ item: { ...item, adjustments }, date: today, now }).quote
    .newInterestCents;
}

/**
 * Posted interest can only be topped up by the settlement, never lowered, so an installment whose
 * terms now produce less must have it replaced. Interest that was forgiven stays beside its
 * forgiveness, and a settled installment never turns into credit.
 */
export function interestCorrection(item: SettlementItem, clock: Clock): InterestCorrection | null {
  const posted = item.adjustments.filter((row) => isPosted(row));
  if (item.waivedAt || posted.length === 0) return null;
  const { balanceCents } = settlementLine({ item, date: clock.today, now: clock.now }).quote;
  if (balanceCents <= 0) return null;
  const beforeCents = sum(posted);
  const forgivenCents = -sum(
    item.adjustments.filter((row) => row.chargeOnly && row.amountCents < 0),
  );
  const afterCents = Math.max(
    accruedInterest(item, clock),
    forgivenCents,
    beforeCents - balanceCents,
  );
  if (afterCents >= beforeCents) return null;
  return { adjustmentIds: posted.map((row) => row.id), beforeCents, afterCents };
}

/** The installment as the settlement will read it once the correction is saved. */
export function withInterest(
  item: SettlementItem,
  correction: InterestCorrection | null,
): SettlementItem {
  if (!correction) return item;
  const replaced = item.adjustments.find((row) => isInterest(row))!;
  return {
    ...item,
    adjustments: [
      ...item.adjustments.filter((row) => !isPosted(row)),
      ...(correction.afterCents > 0 ? [{ ...replaced, amountCents: correction.afterCents }] : []),
    ],
  };
}

/** The replaced rows stay on record as deleted, so an undo can bring back the same ones. */
export async function saveInterest(
  database: FinanceDatabase,
  input: { installmentId: string; correction: InterestCorrection; staffUserId: string; now: Date },
): Promise<void> {
  const { installmentId, correction, staffUserId, now } = input;
  const where = { id: { in: correction.adjustmentIds } };
  // Keeping the original date leaves receipts dated after it possible.
  const latest = await database.installmentAdjustment.findFirstOrThrow({
    where,
    orderBy: { effectiveDate: "desc" },
    select: { effectiveDate: true },
  });
  await database.installmentAdjustment.updateMany({
    where,
    data: { deletedAt: now, updatedById: staffUserId },
  });
  if (correction.afterCents === 0) return;
  await database.installmentAdjustment.create({
    data: {
      installmentId,
      type: "INTEREST",
      amountCents: correction.afterCents,
      effectiveDate: latest.effectiveDate,
      reason: "Juros contratuais corrigidos pelo remanejamento",
      createdById: staffUserId,
      updatedById: staffUserId,
    },
  });
}
