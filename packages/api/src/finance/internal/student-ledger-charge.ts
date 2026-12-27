import { priceAfterDiscountCents } from "@lazuli/domain";
import { z, type LedgerCharge, type LedgerEnrollment } from "@lazuli/validators";
import { storedTermsSchema } from "./installment-terms.js";
import type { AdjustmentRow, ChargeRow, ContractRow } from "./student-ledger-query.js";

const PERCENT = 100;
type Terms = LedgerEnrollment["rules"][number]["terms"];
type Rates = Pick<ContractRow, "interestPct" | "punctualityPct" | "lateFeeCents" | "discountCents">;
type Settled = NonNullable<LedgerCharge["settled"]>;
const TERM_NAMES = ["lateFee", "interest", "punctuality", "discount"] as const;
const storedJsonSchema = z.string().transform((text) => storedTermsSchema.parse(JSON.parse(text)));

/** The stored percentages in money, for a charge of this amount. */
export function termsOn(baseCents: number | null, rates: Rates): Terms {
  const { interestPct, punctualityPct, lateFeeCents, discountCents } = rates;
  const onBase = (pct: number | null, amount: (base: number, pct: number) => number) =>
    pct === null || baseCents === null ? null : amount(baseCents, pct);
  return {
    lateFee: lateFeeCents,
    interest: onBase(interestPct, (base, pct) => Math.round((base * pct) / PERCENT)),
    punctuality: onBase(punctualityPct, (base, pct) => base - priceAfterDiscountCents(base, pct)),
    discount: discountCents,
  };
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

/** Late fee and interest no payment reached yet: each one settles them before the charge itself. */
function pendingCharges(charges: AdjustmentRow[], receipts: LedgerCharge["receipts"]): number {
  const received = new Set(receipts.map(({ id }) => id));
  let pending = sum(charges.filter(({ receiptId }) => !receiptId || !received.has(receiptId)));
  for (const { id, cents } of receipts) {
    const added = sum(charges.filter(({ receiptId }) => receiptId === id));
    pending = Math.max(0, pending + added - cents);
  }
  return pending;
}

/** What came in was for, read from the entries each receipt left, so it adds up to the balance. */
function settledOf(
  { receipts, waived }: ChargeRow,
  { entries, owed }: { entries: AdjustmentRow[]; owed: number },
): Settled {
  // A forgiven late fee or interest was never charged, so it only takes back its own entry.
  const charges = entries.filter((row) => !isPunctuality(row));
  const pending = waived ? 0 : Math.min(Math.max(0, owed), pendingCharges(charges, receipts));
  const paid = Math.max(0, sum(charges) - pending);
  const lateFee = Math.min(paid, sum(charges.filter(({ type }) => type === "LATE_FEE")));
  return {
    punctual: Math.max(0, -sum(entries.filter((row) => isPunctuality(row)))),
    lateFee: Math.max(0, lateFee),
    interest: paid - Math.max(0, lateFee),
    forgiven: waived ? Math.max(0, owed) : 0,
    excess: Math.max(0, -owed),
    pending,
  };
}

function ownTerms(
  row: ChargeRow,
  { contract, cents }: { contract: ContractRow | undefined; cents: number },
): LedgerCharge["own"] {
  if (row.kind !== "TUITION" || !contract) return {};
  const agreed = row.agreedTerms === null ? null : storedJsonSchema.parse(row.agreedTerms);
  const followed = termsOn(contract.monthlyCents, contract);
  const terms = termsOn(cents, {
    ...contract,
    ...(agreed && {
      interestPct: agreed.interestRatePctMonthly,
      punctualityPct: agreed.punctualityDiscountPct,
      lateFeeCents: agreed.fixedLateFeeCents,
    }),
  });
  return Object.fromEntries(
    TERM_NAMES.filter((name) => terms[name] !== followed[name]).map((name) => [name, terms[name]]),
  );
}

export function ledgerCharge(
  row: ChargeRow,
  { contract, enrollmentId }: { contract: ContractRow | undefined; enrollmentId: string | null },
): { charge: LedgerCharge; balance: number } {
  const changed = sum(row.adjustments.filter((entry) => changesAmount(entry)));
  const entries = row.adjustments.filter((entry) => !changesAmount(entry));
  const owed = row.cents + sum(row.adjustments) - sum(row.receipts);
  const cents = row.cents + Math.max(0, changed);
  const own = ownTerms(row, { contract, cents });
  const discount = row.kind === "TUITION" ? (contract?.discountCents ?? 0) : 0;
  const received = row.receipts.length > 0;
  const canceled = row.canceled || (row.waived && !received);
  return {
    charge: {
      id: row.id,
      kind: row.kind,
      description: row.description ?? "",
      enrollmentId,
      due: row.due,
      cents,
      own: changed < 0 ? { ...own, discount: discount - changed } : own,
      credits: [],
      receipts: row.receipts.map(({ payment: _payment, ...receipt }) => receipt),
      settled: received ? settledOf(row, { entries, owed }) : null,
      canceled,
      past: row.recordedLate,
    },
    balance: canceled || row.waived ? 0 : Math.max(0, owed),
  };
}
