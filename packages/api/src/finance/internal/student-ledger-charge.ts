import { priceAfterDiscountCents, settledFrom, type SettlementHistory } from "@lazuli/domain";
import { holdsBack } from "@lazuli/domain/student-ledger";
import { z, type LedgerCharge, type LedgerEnrollment } from "@lazuli/validators";
import { storedTermsSchema } from "./installment-terms.js";
import type { AdjustmentRow, ChargeRow, ContractRow } from "./student-ledger-query.js";

const PERCENT = 100;
type Terms = LedgerEnrollment["rules"][number]["terms"];
type Rates = Pick<ContractRow, "interestPct" | "punctualityPct" | "lateFeeCents" | "discountCents">;
const TERM_NAMES = ["lateFee", "interest", "punctuality", "discount"] as const;
const storedJsonSchema = z.string().transform((text) => storedTermsSchema.parse(JSON.parse(text)));

/**
 * What the percentages of the terms are over: the amount less the fixed discount. When the discount
 * takes all of it nothing is charged, and the terms stay as they are over the whole amount.
 */
export const termsBase = (amountCents: number, discountCents: number | null): number =>
  amountCents - (discountCents ?? 0) > 0 ? amountCents - (discountCents ?? 0) : amountCents;

/** The stored percentages in money, for a charge of this amount; the fixed discount comes first. */
export function termsOn(amountCents: number | null, rates: Rates): Terms {
  const { interestPct, punctualityPct, lateFeeCents, discountCents } = rates;
  const baseCents = amountCents === null ? null : termsBase(amountCents, discountCents);
  const onBase = (
    pct: number | null,
    amount: (base: number, pct: number) => number,
  ): number | null => (pct === null || baseCents === null ? null : amount(baseCents, pct));
  return {
    lateFee: lateFeeCents,
    interest: onBase(interestPct, (base, pct) => Math.round((base * pct) / PERCENT)),
    punctuality: onBase(punctualityPct, (base, pct) => base - priceAfterDiscountCents(base, pct)),
    discount: discountCents,
  };
}

type ChargePrice = {
  cents: number;
  /** Everything let go for any day, loose entries too. */
  discountCents: number;
  /** The amount written on the installment, and the discount written there as fixed. */
  nominal: { cents: number; discountCents: number };
};
/**
 * The terms as the settlement charges them. Interest runs over what is owed, so any discount lowers
 * it; the discount for paying on time is over the agreed amount, which a loose entry never changed.
 */
export function chargedTerms(
  { cents, discountCents, nominal }: ChargePrice,
  rates: Omit<Rates, "discountCents">,
): Omit<Terms, "discount"> {
  const { lateFee, interest } = termsOn(cents, { ...rates, discountCents });
  const { punctuality } = termsOn(nominal.cents, {
    ...rates,
    discountCents: nominal.discountCents,
  });
  return { lateFee, interest, punctuality };
}

const sum = (rows: readonly { cents: number }[]): number =>
  rows.reduce((total, row) => total + row.cents, 0);
/** A discount or a correction staff made on the charge itself, not on one of its receipts. */
const changesAmount = ({ type, role, receiptId, chargeOnly }: AdjustmentRow): boolean =>
  receiptId === null &&
  role === null &&
  !chargeOnly &&
  (type === "DISCOUNT" || type === "CORRECTION");
const isPunctuality = ({ role }: AdjustmentRow): boolean => role === "RECEIPT_PUNCTUALITY";
const isWriteOff = ({ role }: AdjustmentRow): boolean => role === "RECEIPT_WRITE_OFF";
const isFixedDiscount = ({ role }: AdjustmentRow): boolean => role === "FIXED_DISCOUNT";

/**
 * Late fee and interest posted by a negotiation. What fits a receipt to another entered before it
 * has no receipt either, but it is of that receipt's day.
 */
function unpaidCharges(charges: AdjustmentRow[], { receipts, agreements }: ChargeRow): number {
  const received = new Set(receipts.map(({ ownId }) => ownId));
  const days = new Set(agreements.filter(({ undone }) => !undone).map(({ on }) => on));
  return sum(
    charges.filter(({ receiptId, on }) => days.has(on) && (!receiptId || !received.has(receiptId))),
  );
}

function ownTerms(
  row: ChargeRow,
  {
    contract,
    ...input
  }: { contract: ContractRow | undefined; cents: number; discount: number; fixed: number },
): LedgerCharge["own"] {
  const { cents, discount, fixed } = input;
  if (row.kind !== "TUITION" || !contract) return discount > 0 ? { discount } : {};
  const agreed = row.agreedTerms === null ? null : storedJsonSchema.parse(row.agreedTerms);
  const followed = termsOn(contract.monthlyCents, contract);
  const rates = agreed
    ? {
        interestPct: agreed.interestRatePctMonthly,
        punctualityPct: agreed.punctualityDiscountPct,
        lateFeeCents: agreed.fixedLateFeeCents,
      }
    : contract;
  const nominal = { cents: row.cents, discountCents: fixed };
  const terms: Terms = {
    ...chargedTerms({ cents, discountCents: discount, nominal }, rates),
    // None at all and a discount of zero are the same charge.
    discount: discount === (contract.discountCents ?? 0) ? contract.discountCents : discount,
  };
  return Object.fromEntries(
    TERM_NAMES.filter((name) => terms[name] !== followed[name]).map((name) => [name, terms[name]]),
  );
}

function extendedOf(row: ChargeRow, charges: AdjustmentRow[]): LedgerCharge["extended"] {
  const standing = row.agreements.filter(({ undone }) => !undone);
  const [agreement] = standing;
  if (!agreement) return null;
  const { on } = agreement;
  const forgiven = standing
    .filter((other) => other.on === on)
    .reduce((total, { reductionCents }) => total + reductionCents, 0);
  return {
    on,
    owed: Math.max(0, unpaidCharges(charges, row)),
    from: on > row.due ? on : row.due,
    ...(forgiven > 0 && { forgiven }),
  };
}

const lastTitle = (rows: AdjustmentRow[]): string | undefined =>
  rows.findLast(({ title }) => title !== null)?.title ?? undefined;
/** The names of the one-off discounts: the one of the charge itself and the ones of its receipts. */
function titlesOf(
  { adjustments }: ChargeRow,
  { discount }: LedgerCharge["own"],
): {
  own: string | undefined;
  ofReceipt: (ownId: string | null) => string | undefined;
} {
  return {
    own: discount
      ? lastTitle(adjustments.filter((entry) => isFixedDiscount(entry) || changesAmount(entry)))
      : undefined,
    ofReceipt: (ownId) =>
      ownId === null
        ? undefined
        : lastTitle(adjustments.filter((entry) => isWriteOff(entry) && entry.receiptId === ownId)),
  };
}

/** A receipt that was all given back stays listed, and holds nothing. */
const isCanceled = ({ canceled, waived, receipts }: ChargeRow): boolean =>
  canceled || (waived && receipts.every(({ cents }) => cents === 0));

export function ledgerCharge(
  row: ChargeRow,
  input: {
    contract: ContractRow | undefined;
    enrollmentId: string | null;
    timeline: SettlementHistory;
  },
): { charge: LedgerCharge; balance: number } {
  const { contract, enrollmentId, timeline } = input;
  const changed = sum(row.adjustments.filter((entry) => changesAmount(entry)));
  const fixed = sum(row.adjustments.filter((entry) => isFixedDiscount(entry)));
  const entries = row.adjustments.filter(
    (entry) => !changesAmount(entry) && !isFixedDiscount(entry),
  );
  const paid = row.receipts.reduce((total, receipt) => total + receipt.own, 0);
  const owed = row.cents + sum(row.adjustments) - paid - sum(row.credits);
  const cents = row.cents + Math.max(0, changed);
  const discount = Math.max(0, -changed) - fixed;
  const received = row.receipts.length > 0;
  const canceled = isCanceled(row);
  const own = ownTerms(row, { contract, cents, discount, fixed: -fixed });
  const titles = titlesOf(row, own);
  return {
    charge: {
      id: row.id,
      kind: row.kind,
      description: row.description ?? "",
      enrollmentId,
      due: row.due,
      // Another screen may have changed the date without knowing about the day.
      ...(row.ofDay !== null && holdsBack(row.due, row.ofDay) && { ofDay: row.ofDay }),
      cents,
      own,
      ...(titles.own && { discountTitle: titles.own }),
      credits: row.credits,
      receipts: row.receipts.map((receipt) => {
        const forgivenTitle = titles.ofReceipt(receipt.ownId);
        return {
          id: receipt.id,
          on: receipt.on,
          cents: receipt.cents,
          method: receipt.method,
          ...(receipt.uncounted > 0 && { uncounted: receipt.uncounted }),
          ...(forgivenTitle && { forgivenTitle }),
        };
      }),
      settled: received ? settledFrom(timeline, row.receipts) : null,
      extended: extendedOf(
        row,
        entries.filter((entry) => !isPunctuality(entry) && !isWriteOff(entry)),
      ),
      canceled,
      ...(canceled && row.bookKept && { bookKept: true as const }),
      past: row.recordedLate,
    },
    balance: canceled || row.waived ? 0 : Math.max(0, owed),
  };
}
