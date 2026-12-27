import {
  completedDiscount,
  quoteSettlement,
  settlementCorrections,
  settlementKnownOn,
  type SettlementHistory,
} from "@lazuli/domain";
import { PUNCTUALITY_REASONS, type SettlementItem } from "./settlement-data.js";
import {
  adjustmentDate,
  CORRECTION_REASONS,
  isBackdatedCorrection,
  lastFactDate,
  netCents,
  settlementHistory,
} from "./settlement-history.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

type Adjustment = SettlementItem["adjustments"][number];
type Dated = { date: string; amountCents: number };
type Entry = Dated & {
  role: "BACKDATED_INTEREST" | "BACKDATED_FORGIVENESS" | "RECEIPT_PUNCTUALITY";
  reason: string;
  /** The receipt that completed a discount; corrections belong to no receipt. */
  paymentAllocationId: string | null;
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
const keys = (rows: (Dated & { role: string | null })[]): string =>
  JSON.stringify(rows.map((row) => [row.date, row.amountCents, row.role]).toSorted());
const correction = (row: Dated, role: keyof typeof CORRECTION_REASONS): Entry => ({
  ...row,
  role,
  reason: CORRECTION_REASONS[role],
  paymentAllocationId: null,
});

/** What the books say is owed, before any interest not posted yet. */
const recordedCents = (item: SettlementItem): number =>
  item.amountCents +
  sum(item.adjustments) -
  item.allocations.reduce((total, row) => total + netCents(row), 0);

/** An earlier due date makes a waiver cover interest nobody posted; it goes on the books first. */
function interestToPost(history: SettlementHistory, waivers: Dated[]): Dated[] {
  const posted: Dated[] = [];
  for (const { date, amountCents } of waivers) {
    if (amountCents >= 0) continue;
    const known = settlementKnownOn(history, date);
    const missingCents = quoteSettlement(known).newInterestCents - sum(posted);
    const cents = Math.min(-amountCents, missingCents);
    if (cents > 0) posted.push({ date, amountCents: cents });
  }
  return posted;
}

/** Interest already paid is not given back as credit: the latest corrections give way first. */
function withoutCredit(takenBack: Dated[], creditCents: number): Dated[] {
  let excess = creditCents;
  return takenBack
    .toReversed()
    .flatMap((row) => {
      const kept = Math.min(excess, -row.amountCents);
      excess -= kept;
      return row.amountCents + kept === 0 ? [] : [{ ...row, amountCents: row.amountCents + kept }];
    })
    .toReversed();
}

/** Replays every dated fact against the terms, whatever was corrected before. */
function wantedCorrections(item: SettlementItem): Entry[] {
  const history = settlementHistory(
    item,
    item.adjustments.filter((row) => !isBackdatedCorrection(row)),
  );
  const through = lastFactDate(history);
  const posted = interestToPost(history, settlementCorrections(history, through).waivers);
  // Interest posted on later dates did not know about it, so everything is weighed together.
  const { interest, waivers, balanceCents } = settlementCorrections(
    { ...history, postedInterest: [...history.postedInterest, ...posted] },
    through,
  );
  const credit = Math.max(0, -balanceCents);
  return [
    ...waivers.map((row) => correction(row, "BACKDATED_FORGIVENESS")),
    ...[...posted, ...withoutCredit(interest, credit)].map((row) =>
      correction(row, "BACKDATED_INTEREST"),
    ),
  ];
}

/** The new terms may make receipts already on the books enough, on time, for the discount. */
function wantedDiscount(item: SettlementItem): Entry[] {
  if (item.adjustments.some((row) => row.role === "RECEIPT_PUNCTUALITY")) return [];
  const discount = completedDiscount(settlementHistory(item));
  const openCents = recordedCents(item);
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
  if (item.waivedAt || recordedCents(item) <= 0) return null;
  const replaced = item.adjustments.filter((row) => isBackdatedCorrection(row));
  const current = replaced.map((row) => ({ ...row, date: adjustmentDate(row) }));
  const corrections = wantedCorrections(item);
  const entries = [
    ...corrections,
    ...wantedDiscount(withEntries(item, { entries: corrections, now: new Date() })),
  ];
  if (keys(current) === keys(entries)) return null;
  const postedCents = sum(item.adjustments.filter((row) => isPostedInterest(row)));
  return {
    replacedIds: replaced.map((row) => row.id),
    entries,
    beforeCents: postedCents + sum(current),
    afterCents: postedCents + sum(corrections),
  };
}

const columns = ({ role, amountCents, reason, date, paymentAllocationId }: Entry) =>
  ({
    type: role === "RECEIPT_PUNCTUALITY" ? "DISCOUNT" : "CORRECTION",
    role,
    chargeOnly: role !== "RECEIPT_PUNCTUALITY",
    amountCents,
    reason,
    paymentAllocationId,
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
    agreementId: null,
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
