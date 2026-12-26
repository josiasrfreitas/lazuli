import { settlementCorrections } from "@lazuli/domain";
import { settlementLine, type SettlementItem } from "./settlement-data.js";
import {
  CORRECTION_REASONS,
  isBackdatedCorrection,
  lastFactDate,
  settlementHistory,
  settlementOn,
} from "./settlement-history.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

type Clock = { today: string; now: Date };
type Adjustment = SettlementItem["adjustments"][number];
type Entry = { date: string; amountCents: number; reason: string };

/** What the books need once an installment's terms change, and the interest posted either way. */
export type InterestCorrection = {
  replacedIds: string[];
  entries: Entry[];
  beforeCents: number;
  afterCents: number;
};

const sum = (rows: { amountCents: number }[]): number =>
  rows.reduce((total, row) => total + row.amountCents, 0);
const interestOf = (rows: Entry[]): number =>
  sum(rows.filter((row) => row.reason === CORRECTION_REASONS.interest));
const keys = (rows: Entry[]): string =>
  JSON.stringify(rows.map((row) => [row.date, row.amountCents, row.reason]).toSorted());

/** Replays every dated fact against the terms, whatever was corrected before. */
function wantedEntries(item: SettlementItem): Entry[] {
  const history = settlementHistory(
    item,
    item.adjustments.filter((row) => !isBackdatedCorrection(row)),
  );
  const through = lastFactDate(history);
  const { interestCents, reductions, balanceCents } = settlementCorrections(
    settlementOn(history, through),
  );
  // Interest already paid is not given back as credit.
  const takenBackCents = Math.max(0, -interestCents - Math.max(0, -balanceCents));
  return [
    ...reductions.map((row) => ({ ...row, reason: CORRECTION_REASONS.forgiveness })),
    ...(takenBackCents === 0
      ? []
      : [{ date: through, amountCents: -takenBackCents, reason: CORRECTION_REASONS.interest }]),
  ];
}

/**
 * Interest and forgiveness on the books were worked out from the terms of their day. New terms may
 * support less of both, so the difference is corrected beside them. Always derived from the whole
 * history, never from the last correction; a settled installment stays settled.
 */
export function interestCorrection(item: SettlementItem, clock: Clock): InterestCorrection | null {
  if (item.waivedAt) return null;
  const { balanceCents } = settlementLine({ item, date: clock.today, now: clock.now }).quote;
  if (balanceCents <= 0) return null;
  const replaced = item.adjustments.filter((row) => isBackdatedCorrection(row));
  const current = replaced.map((row) => ({
    date: toDateOnlyString(row.effectiveDate ?? row.createdAt),
    amountCents: row.amountCents,
    reason: row.reason ?? "",
  }));
  const entries = wantedEntries(item);
  if (keys(current) === keys(entries)) return null;
  const postedCents = sum(
    item.adjustments.filter((row) => row.type === "INTEREST" && !row.chargeOnly),
  );
  return {
    replacedIds: replaced.map((row) => row.id),
    entries,
    beforeCents: postedCents + interestOf(current),
    afterCents: postedCents + interestOf(entries),
  };
}

/** The installment as the settlement will read it once the correction is saved. */
export function withInterest(
  item: SettlementItem,
  { correction, now }: { correction: InterestCorrection | null; now: Date },
): SettlementItem {
  // Only entries already on the books can need a correction.
  const [template] = item.adjustments;
  if (!correction || !template) return item;
  const added = correction.entries.map((entry): Adjustment => ({
    ...template,
    type: "CORRECTION",
    chargeOnly: true,
    amountCents: entry.amountCents,
    reason: entry.reason,
    effectiveDate: toDateOnly(entry.date),
    createdAt: now,
  }));
  return {
    ...item,
    adjustments: [...item.adjustments.filter((row) => !isBackdatedCorrection(row)), ...added],
  };
}

export async function saveInterest(
  database: FinanceDatabase,
  input: { installmentId: string; correction: InterestCorrection; staffUserId: string; now: Date },
): Promise<void> {
  const { installmentId, correction, staffUserId, now } = input;
  await database.installmentAdjustment.updateMany({
    where: { id: { in: correction.replacedIds } },
    data: { deletedAt: now, updatedById: staffUserId },
  });
  for (const { date, amountCents, reason } of correction.entries)
    await database.installmentAdjustment.create({
      data: {
        installmentId,
        type: "CORRECTION",
        chargeOnly: true,
        amountCents,
        reason,
        effectiveDate: toDateOnly(date),
        createdById: staffUserId,
        updatedById: staffUserId,
      },
    });
}
