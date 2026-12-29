import { randomUUID } from "node:crypto";
import { Prisma } from "@lazuli/db/prisma";
import { quoteSettlement, settlementKnownOn } from "@lazuli/domain";
import type { ManualCharges } from "@lazuli/validators";
import { PaymentGuidanceError, type GuidanceReceipt } from "./payment-guidance.js";
import { wantedCorrections } from "./settlement-corrections.js";
import { settlementLine, type SettlementItem, type SettlementLine } from "./settlement-data.js";
import {
  chargeEntryType,
  CORRECTION_REASONS,
  isBackdatedCorrection,
  isPunctualityDiscount,
  isStanding,
  netCents,
  PUNCTUALITY_REASONS,
  settlementHistory,
  settlementTerms,
  standingCents,
} from "./settlement-history.js";
import {
  isReceivablePayment,
  settlementEntries,
  type SettlementEntry,
} from "./settlement-write.js";
import { type FinanceDatabase, toDateOnly, toDateOnlyString } from "./shared.js";

type Agreement = SettlementItem["agreements"][number];
type Allocation = SettlementItem["allocations"][number];
type Adjustment = SettlementItem["adjustments"][number];
type ReversalLine = Allocation["reversals"][number];
type LaterFact =
  | { at: Date; receipt: Allocation }
  | { at: Date; refund: ReversalLine }
  | { at: Date; agreement: Agreement };

/** What a receipt puts on the books, worked out again when it is replayed; the rest stays with it. */
const REPLAYED_ROLES = new Set<Adjustment["role"]>([
  "RECEIPT_INTEREST",
  "RECEIPT_PUNCTUALITY",
  "RECEIPT_LATE_FEE",
  "RECEIPT_TYPED_INTEREST",
  "RECEIPT_REPLACED_INTEREST",
  "RECEIPT_FORGIVENESS",
]);

export type SettlementReplay = {
  /** The installment as it is left, corrections included; nothing is written here. */
  item: SettlementItem;
  /** Receipts that no longer fit, the newest first: the order they are cancelled in. */
  misfits: GuidanceReceipt[];
};
type ReplayInput = {
  /** When the first thing to work out again was recorded. */
  since: Date;
  /** The negotiation to leave out, when that is what is being undone. */
  undone?: Agreement;
  /** The due date was wrong: a receipt that is on time by the right one had no late fee to pay. */
  isRedated?: boolean;
};

/**
 * The installment as if a receipt or a negotiation had never happened. Whatever was recorded since
 * then is entered again in the same order and by the same rules as a new payment, with what staff
 * chose on each one, so the books end as if only the rest had been registered.
 */
export function replaySettlement(item: SettlementItem, input: ReplayInput): SettlementReplay {
  const { facts, base } = splitHistory(item, input);
  let state = corrected(base).item;
  const misfits: GuidanceReceipt[] = [];
  for (const fact of facts) {
    if ("refund" in fact) state = withRefund(state, fact.refund);
    else if ("agreement" in fact) state = withAgreement(state, { item, ...fact });
    else {
      const next = withReceipt(state, {
        receipt: fact.receipt,
        asReceived: without(fact.receipt, (line) => isRefundSince(line, input.since)),
        recorded: item.adjustments.filter((row) => row.paymentAllocationId === fact.receipt.id),
        isRedated: input.isRedated === true,
      });
      if (next) state = next;
      else misfits.unshift(namedReceipt(fact.receipt));
    }
  }
  return { item: { ...state, dueDate: dueDateAfter(item, input) }, misfits };
}

const isRefundSince = ({ reversal, leftOut }: ReversalLine, since: Date): boolean =>
  reversal.kind === "REFUND" && !leftOut && reversal.createdAt >= since;

function dueDateAfter(item: SettlementItem, { undone }: ReplayInput): Date {
  return undone?.newDueDate ? undone.previousDueDate : item.dueDate;
}

/** What stays on the books as it is, and what is entered again on top of it, in order. */
function splitHistory(
  item: SettlementItem,
  input: ReplayInput,
): { base: SettlementItem; facts: LaterFact[] } {
  const { since, undone } = input;
  const receipts = item.allocations.filter(
    (row) => row.paymentEntry.createdAt >= since && isStanding(row),
  );
  const agreements = item.agreements.filter(
    (row) => row.createdAt >= since && row.id !== undone?.id,
  );
  // A cancelled receipt leaves nothing behind either.
  const replayed = new Set<string | null>(
    [...receipts, ...item.allocations.filter((row) => !isStanding(row))].map((row) => row.id),
  );
  const negotiated = new Set<string | null>(
    [...agreements, ...(undone ? [undone] : [])].map((row) => row.id),
  );
  const again = new Set(receipts.map((row) => row.id));
  const facts: LaterFact[] = [
    ...receipts.map((receipt) => ({ at: receipt.paymentEntry.createdAt, receipt })),
    ...agreements.map((agreement) => ({ at: agreement.createdAt, agreement })),
    ...item.allocations.flatMap((row) =>
      row.reversals
        .filter((line) => isRefundSince(line, since))
        .map((refund) => ({ at: refund.reversal.createdAt, refund })),
    ),
  ].toSorted((left, right) => +left.at - +right.at);
  const base = {
    ...item,
    dueDate:
      agreements.length > 0
        ? (item.agreements[0]?.previousDueDate ?? item.dueDate)
        : dueDateAfter(item, input),
    agreements: item.agreements.filter((row) => !negotiated.has(row.id)),
    adjustments: item.adjustments.filter(
      (row) => !negotiated.has(row.agreementId) && !replayed.has(row.paymentAllocationId),
    ),
    allocations: item.allocations
      .filter((row) => !again.has(row.id))
      .map((row) => without(row, (line) => isRefundSince(line, since))),
  };
  return { base, facts };
}

/** What was agreed stays as it was; interest a cancelled receipt had posted is posted by it now. */
function withAgreement(
  state: SettlementItem,
  { item, agreement }: { item: SettlementItem; agreement: Agreement },
): SettlementItem {
  const date = toDateOnlyString(agreement.effectiveDate);
  const entries = item.adjustments.filter(
    (row) => row.agreementId === agreement.id && !isBackdatedCorrection(row),
  );
  const interestCents = entries.some((row) => row.role === "AGREEMENT_INTEREST")
    ? 0
    : quoteSettlement(settlementKnownOn(settlementHistory(state), date)).newInterestCents;
  if (interestCents > 0)
    entries.push(
      newAdjustment(item.id, {
        type: "INTEREST",
        role: "AGREEMENT_INTEREST",
        amountCents: interestCents,
        reason: "Juros apurados na tratativa",
        effectiveDate: agreement.effectiveDate,
        createdAt: agreement.createdAt,
        paymentAllocationId: null,
        agreementId: agreement.id,
      }),
    );
  return corrected({
    ...state,
    agreements: [...state.agreements, agreement].toSorted(
      (left, right) =>
        +left.effectiveDate - +right.effectiveDate || +left.createdAt - +right.createdAt,
    ),
    adjustments: [...state.adjustments, ...entries],
  }).item;
}

/** Entries of the replay that are not on the books yet, and those on the books that go. */
function replayedEntries(
  before: SettlementItem,
  after: SettlementItem,
): { created: Adjustment[]; removedIds: string[] } {
  // Corrections are fitted again by the reconciliation that follows every change.
  const entries = (item: SettlementItem): Map<string, Adjustment> =>
    new Map(
      item.adjustments.filter((row) => !isBackdatedCorrection(row)).map((row) => [row.id, row]),
    );
  const [kept, recorded] = [entries(after), entries(before)];
  return {
    created: [...kept.values()].filter((row) => !recorded.has(row.id)),
    removedIds: [...recorded.keys()].filter((id) => !kept.has(id)),
  };
}

/** Writes what the replay changed; the corrections are left to the reconciliation that follows. */
export async function persistReplay(
  database: FinanceDatabase,
  input: { before: SettlementItem; after: SettlementItem; staffUserId: string; now: Date },
): Promise<void> {
  const { before, after, staffUserId, now } = input;
  const { created, removedIds } = replayedEntries(before, after);
  await database.installmentAdjustment.updateMany({
    where: { id: { in: removedIds } },
    data: { deletedAt: now, updatedById: staffUserId },
  });
  await database.installmentAdjustment.createMany({
    data: created.map((row) => ({ ...row, createdById: staffUserId, updatedById: staffUserId })),
  });
}

const without = (row: Allocation, isLeftOut: (line: ReversalLine) => boolean): Allocation => ({
  ...row,
  reversals: row.reversals.filter((line) => !isLeftOut(line)),
});

function namedReceipt(row: Allocation): GuidanceReceipt {
  return {
    paymentEntryId: row.paymentEntryId,
    paymentAllocationId: row.id,
    date: toDateOnlyString(row.paymentEntry.date),
    amountCents: netCents(row),
  };
}

function withRefund(state: SettlementItem, refund: ReversalLine): SettlementItem {
  return corrected({
    ...state,
    allocations: state.allocations.map((row) =>
      row.id === refund.paymentAllocationId
        ? { ...row, reversals: [...row.reversals.filter((line) => line.id !== refund.id), refund] }
        : row,
    ),
  }).item;
}

type Received = {
  receipt: Allocation;
  asReceived: Allocation;
  recorded: Adjustment[];
  isRedated: boolean;
};

/** Null when it does not fit. One too large on its own still fits if the excess was given back. */
function withReceipt(state: SettlementItem, input: Received): SettlementItem | null {
  const { receipt, asReceived, ...rest } = input;
  const received = recordReceipt(state, { receipt: asReceived, ...rest });
  if (received || asReceived.reversals.length === receipt.reversals.length) return received;
  const refunds = without(receipt, (line) => line.reversal.kind !== "REFUND" || line.leftOut);
  return recordReceipt(
    { ...state, allocations: [...state.allocations, { ...refunds, amountCents: 0 }] },
    { receipt, ...rest },
  );
}

function recordReceipt(
  state: SettlementItem,
  { receipt, recorded, isRedated }: Omit<Received, "asReceived">,
): SettlementItem | null {
  const line = fittingLine(state, { receipt, recorded, isRedated });
  if (!line) return null;
  const entries = settlementEntries(line, toDateOnlyString(receipt.paymentEntry.date)).map(
    (entry) =>
      recorded.find((row) => isSameEntry(row, entry)) ??
      // Dated as the receipt that makes it, which is what orders the facts of one day.
      newAdjustment(state.id, {
        ...entry,
        paymentAllocationId: receipt.id,
        createdAt: receipt.paymentEntry.createdAt,
      }),
  );
  const { item, creditCents } = corrected({
    ...state,
    allocations: [...state.allocations.filter((row) => row.id !== receipt.id), receipt],
    adjustments: [
      ...state.adjustments,
      ...entries,
      ...recorded.filter((row) => !REPLAYED_ROLES.has(row.role)),
    ],
  });
  return creditCents > 0 ? null : item;
}

function fittingLine(
  item: SettlementItem,
  received: Omit<Received, "asReceived">,
): SettlementLine | null {
  const { receipt } = received;
  try {
    const line = settlementLine({
      item,
      date: toDateOnlyString(receipt.paymentEntry.date),
      amountCents: standingCents(receipt),
      charges: chosenCharges(item, received),
      now: receipt.paymentEntry.createdAt,
    });
    return isReceivablePayment(line) ? line : null;
  } catch (error) {
    if (error instanceof PaymentGuidanceError) return null;
    throw error;
  }
}

const hasRole = (recorded: Adjustment[], role: Adjustment["role"]): boolean =>
  recorded.some((row) => row.role === role);
const hasTypedInterest = ({ receipt, recorded }: Pick<Received, "receipt" | "recorded">): boolean =>
  receipt.replacesInterest ||
  hasRole(recorded, "RECEIPT_TYPED_INTEREST") ||
  hasRole(recorded, "RECEIPT_REPLACED_INTEREST");

/** What staff typed or granted on the receipt; the rest is worked out by the contract. */
function chosenCharges(
  state: SettlementItem,
  { receipt, recorded, isRedated }: Omit<Received, "asReceived">,
): ManualCharges | undefined {
  const isOnTime =
    isRedated && toDateOnlyString(receipt.paymentEntry.date) <= settlementTerms(state).dueDate;
  const centsOf = (role: Adjustment["role"]): number =>
    recorded.filter((row) => row.role === role).reduce((sum, row) => sum + row.amountCents, 0);
  const lateFeeCents = isOnTime ? 0 : centsOf("RECEIPT_LATE_FEE");
  const typesInterest = !isOnTime && hasTypedInterest({ receipt, recorded });
  const charges: ManualCharges = {
    ...(lateFeeCents > 0 ? { lateFeeCents } : {}),
    ...(typesInterest ? { interestCents: centsOf("RECEIPT_TYPED_INTEREST") } : {}),
    ...(grantsDiscount(state, { receipt, recorded }) ? { grantPunctualityDiscount: true } : {}),
    ...(receipt.forgivesCharges || hasRole(recorded, "RECEIPT_FORGIVENESS")
      ? { forgiveCharges: true }
      : {}),
  };
  return Object.keys(charges).length > 0 ? charges : undefined;
}

/** Another receipt may complete the discount now; it is never given twice. */
function grantsDiscount(
  state: SettlementItem,
  { receipt, recorded }: Pick<Received, "receipt" | "recorded">,
): boolean {
  const granted =
    receipt.grantsPunctuality || recorded.some((row) => row.reason === PUNCTUALITY_REASONS.granted);
  return granted && !state.adjustments.some((row) => isPunctualityDiscount(row));
}

const isSameEntry = (row: Adjustment, entry: SettlementEntry): boolean =>
  row.role === entry.role &&
  row.amountCents === entry.amountCents &&
  row.reason === entry.reason &&
  row.effectiveDate !== null &&
  +row.effectiveDate === +entry.effectiveDate;

/** Fits the later entries to the facts before them, as every recorded change does. */
function corrected(item: SettlementItem): { item: SettlementItem; creditCents: number } {
  const { entries, creditCents } = wantedCorrections(item);
  const corrections = entries.map((entry) =>
    newAdjustment(item.id, {
      ...entry,
      type: chargeEntryType(entry.amountCents),
      chargeOnly: true,
      reason: CORRECTION_REASONS[entry.role],
      effectiveDate: toDateOnly(entry.date),
      createdAt: new Date(),
    }),
  );
  return {
    item: {
      ...item,
      adjustments: [
        ...item.adjustments.filter((row) => !isBackdatedCorrection(row)),
        ...corrections,
      ],
    },
    creditCents,
  };
}

const decimal = (value: number | null | undefined): Prisma.Decimal | null =>
  typeof value === "number" ? new Prisma.Decimal(value) : null;

function newAdjustment(
  installmentId: string,
  entry: SettlementEntry & {
    createdAt: Date;
    paymentAllocationId: string | null;
    agreementId?: string | null;
  },
): Adjustment {
  return {
    id: randomUUID(),
    installmentId,
    type: entry.type,
    role: entry.role,
    amountCents: entry.amountCents,
    title: null,
    reason: entry.reason,
    chargeOnly: entry.chargeOnly ?? false,
    effectiveDate: entry.effectiveDate,
    paymentAllocationId: entry.paymentAllocationId,
    agreementId: entry.agreementId ?? null,
    renegotiationId: null,
    ratePct: decimal(entry.ratePct),
    rateMonthlyPct: decimal(entry.rateMonthlyPct),
    rateBasisCents: entry.rateBasisCents ?? null,
    overdueDays: entry.overdueDays ?? null,
    createdAt: entry.createdAt,
    updatedAt: entry.createdAt,
    deletedAt: null,
    createdById: null,
    updatedById: null,
  };
}
