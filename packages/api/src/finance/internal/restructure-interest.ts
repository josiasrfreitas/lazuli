import { completedDiscount } from "@lazuli/domain";
import { wantedCorrections, type CorrectionRole } from "./settlement-corrections.js";
import type { SettlementItem } from "./settlement-data.js";
import {
  adjustmentDate,
  CORRECTION_REASONS,
  isBackdatedCorrection,
  listedBalanceCents,
  isPunctualityDiscount,
  netCents,
  PUNCTUALITY_REASONS,
  settlementHistory,
} from "./settlement-history.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

type Adjustment = SettlementItem["adjustments"][number];
type Entry = {
  date: string;
  amountCents: number;
  role: CorrectionRole | "RECEIPT_PUNCTUALITY";
  reason: string;
  paymentAllocationId: string | null;
  agreementId: string | null;
};

/** What the books need once an installment's terms change, and the interest posted either way. */
export type InterestCorrection = {
  replacedIds: string[];
  entries: Entry[];
  beforeCents: number;
  afterCents: number;
};

const sum = (rows: { amountCents: number }[]): number =>
  rows.reduce((total, row) => total + row.amountCents, 0);
type Compared = Omit<Entry, "role" | "reason"> & { role: string | null };
const keys = (rows: Compared[]): string =>
  JSON.stringify(
    rows
      .map((row) => [
        row.date,
        row.amountCents,
        row.role,
        row.paymentAllocationId ?? row.agreementId,
      ])
      .toSorted(),
  );

/** The new terms may make receipts already on the books enough, on time, for the discount. */
function wantedDiscount(item: SettlementItem): Entry[] {
  if (item.adjustments.some((row) => isPunctualityDiscount(row))) return [];
  const discount = completedDiscount(settlementHistory(item));
  const openCents = listedBalanceCents(item);
  if (!discount || openCents <= 0) return [];
  const { date, amountCents, granted } = discount;
  const receipt = item.allocations.findLast(
    (row) => toDateOnlyString(row.paymentEntry.date) === date && netCents(row) > 0,
  );
  if (!receipt) return [];
  return [
    {
      date,
      amountCents: -Math.min(amountCents, openCents),
      role: "RECEIPT_PUNCTUALITY",
      reason: granted ? PUNCTUALITY_REASONS.granted : PUNCTUALITY_REASONS.onTime,
      paymentAllocationId: receipt.id,
      agreementId: null,
    },
  ];
}

const isPostedInterest = (row: Adjustment): boolean => row.type === "INTEREST" && !row.chargeOnly;

/**
 * Interest, forgiveness and the punctuality discount on the books were worked out from the terms
 * of their day. What new terms do not support is corrected beside them, never rewritten. Always
 * derived from the whole history, not from the last correction; a settled installment stays so.
 */
export function interestCorrection(item: SettlementItem): InterestCorrection | null {
  if (item.waivedAt || listedBalanceCents(item) <= 0) return null;
  const replaced = item.adjustments.filter((row) => isBackdatedCorrection(row));
  const current = replaced.map((row) => ({ ...row, date: adjustmentDate(row) }));
  const corrections = wantedCorrections(item, { keepsPaidInterest: true }).entries.map((row) => ({
    ...row,
    reason: CORRECTION_REASONS[row.role],
  }));
  const corrected = withEntries(item, { entries: corrections, now: new Date() });
  const entries = [...corrections, ...wantedDiscount(corrected)];
  if (keys(current) === keys(entries)) return null;
  const postedCents = sum(item.adjustments.filter((row) => isPostedInterest(row)));
  return {
    replacedIds: replaced.map((row) => row.id),
    entries,
    beforeCents: postedCents + sum(current),
    afterCents: postedCents + sum(corrections),
  };
}

const columns = ({ date, ...entry }: Entry) =>
  ({
    ...entry,
    type: entry.role === "RECEIPT_PUNCTUALITY" ? "DISCOUNT" : "CORRECTION",
    chargeOnly: entry.role !== "RECEIPT_PUNCTUALITY",
    effectiveDate: toDateOnly(date),
  }) as const;

function withEntries(
  item: SettlementItem,
  { entries, now }: { entries: Entry[]; now: Date },
): SettlementItem {
  const added = entries.map((entry): Adjustment => ({
    ...columns(entry),
    id: "",
    installmentId: item.id,
    title: null,
    renegotiationId: null,
    ratePct: null,
    rateMonthlyPct: null,
    rateBasisCents: null,
    overdueDays: null,
    createdAt: now,
    createdById: null,
    updatedAt: now,
    updatedById: null,
    deletedAt: null,
  }));
  return {
    ...item,
    adjustments: [...item.adjustments.filter((row) => !isBackdatedCorrection(row)), ...added],
  };
}

/** The installment as the settlement will read it once the correction is saved. */
export function withInterest(
  item: SettlementItem,
  input: { correction: InterestCorrection | null; now: Date },
): SettlementItem {
  return input.correction
    ? withEntries(item, { entries: input.correction.entries, now: input.now })
    : item;
}

export async function saveInterest(
  database: FinanceDatabase,
  input: { installmentId: string; correction: InterestCorrection; staffUserId: string; now: Date },
): Promise<void> {
  const { installmentId, correction: change, staffUserId, now } = input;
  await database.installmentAdjustment.updateMany({
    where: { id: { in: change.replacedIds } },
    data: { deletedAt: now, updatedById: staffUserId },
  });
  for (const entry of change.entries)
    await database.installmentAdjustment.create({
      data: {
        ...columns(entry),
        installmentId,
        createdById: staffUserId,
        updatedById: staffUserId,
      },
    });
}

/** Corrects installments whose facts or terms changed outside a move. */
export async function correctInterest(
  database: FinanceDatabase,
  input: { items: SettlementItem[]; staffUserId: string; now: Date },
): Promise<void> {
  const { items, staffUserId, now } = input;
  for (const item of items) {
    const change = interestCorrection(item);
    if (change)
      await saveInterest(database, {
        installmentId: item.id,
        correction: change,
        staffUserId,
        now,
      });
  }
}
