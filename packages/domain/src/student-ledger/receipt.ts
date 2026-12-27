import type { SettlementPayment } from "../payment-settlement.js";
import type { SettlementHistory } from "../settlement-corrections.js";
import { accountOf, nextRecordedAt, type Account } from "./account.js";
import {
  enrollmentOf,
  expectedOn,
  monthlyInterest,
  openTuition,
  takesMoney,
  type Expected,
} from "./charges.js";
import { withoutCreditsFrom } from "./credits.js";
import { withTermFrom } from "./terms.js";
import {
  NOTHING_SETTLED,
  type Charge,
  type Credit,
  type LedgerFacts,
  type Receipt,
  type Settled,
} from "./types.js";

/** What to do with the part of the money that the agreement does not explain. */
export type ReceiptAnswer = "open" | "forgive" | "later" | "fee" | "next" | "keep";
/** The case the amount falls into; the screen has one sentence for each. */
export type ReadingCase =
  | "exact"
  | "early"
  | "full"
  | "late-agreed"
  | "late-above"
  | "late-bare"
  | "late-discount"
  | "above"
  | "short";
export type ReceiptReading = {
  case: ReadingCase;
  punctual: number;
  lateFee: number;
  interest: number;
  /** Came in less than expected. */
  missing: number;
  /** Came in more than the charge. */
  extra: number;
  /** The first one is the usual, unless `ask` leaves it to the person. */
  answers: ReceiptAnswer[];
  ask: boolean;
};

type ReadingInput = {
  expected: Expected;
  received: number;
  /** Late fee typed by hand; the rest of what is above the charge is interest. */
  typedFee: number | null;
  /** The person said that no late fee or interest came in: the surplus is never split into them. */
  withoutFees: boolean;
};

const EMPTY = { punctual: 0, lateFee: 0, interest: 0, missing: 0, extra: 0, ask: false };

function lateReading({ expected, received, typedFee, withoutFees }: ReadingInput): ReceiptReading {
  const { base, punctual, lateFee, interest } = expected;
  const suggested = lateFee + interest;
  const above = received - base;
  if (above > 0) {
    // Interest runs by the day, so what goes beyond the agreement is read as a late fee.
    const usual = above > suggested ? above - interest : lateFee;
    const fee = Math.min(above, typedFee ?? usual);
    const agreed = above === suggested && typedFee === null && !withoutFees;
    return {
      ...EMPTY,
      case: agreed ? "late-agreed" : "late-above",
      lateFee: fee,
      interest: above - fee,
      extra: above,
      answers: withoutFees ? ["next", "keep", "fee"] : ["fee", "next", "keep"],
      ask: withoutFees,
    };
  }
  // What stays open settles the late fee and the interest first, and only then the charge.
  const paidFee = Math.min(received, lateFee);
  const first = { lateFee: paidFee, interest: Math.min(received - paidFee, interest) };
  if (above === 0)
    return {
      ...EMPTY,
      case: suggested > 0 ? "late-bare" : "exact",
      missing: suggested,
      answers: suggested > 0 ? ["forgive", "later"] : [],
    };
  if (punctual > 0 && above === -punctual)
    return {
      ...EMPTY,
      ...first,
      case: "late-discount",
      punctual,
      missing: punctual,
      answers: ["forgive", "open"],
    };
  return {
    ...EMPTY,
    ...first,
    case: "short",
    missing: suggested - above,
    answers: ["open", "forgive"],
  };
}

/** The amount and the day are facts. This says what they mean under the agreement. */
export function readReceipt(input: ReadingInput): ReceiptReading {
  const { expected, received } = input;
  const { base, punctual, total, lateFee, interest } = expected;
  // Interest kept from before is owed even while the new date has not come.
  if (expected.late || lateFee + interest > 0) return lateReading(input);
  if (received > base)
    return { ...EMPTY, case: "above", extra: received - base, answers: ["next", "keep"] };
  if (received >= total) {
    const used = base - received;
    let found: ReadingCase = "exact";
    if (used > 0) found = "early";
    else if (punctual > 0) found = "full";
    return { ...EMPTY, case: found, punctual: used, answers: [] };
  }
  return {
    ...EMPTY,
    case: "short",
    punctual,
    missing: total - received,
    answers: ["open", "forgive"],
  };
}

const UNUSUAL_MONTH = 0.2;
/** A few days can turn into an absurd month; then only the late fee is offered as an agreement. */
export function agreeableInterest(interest: number, days: number, base: number): number {
  const monthly = monthlyInterest(interest, days);
  return monthly <= base * UNUSUAL_MONTH ? monthly : 0;
}

function settledBy({ reading, answer, expected, cents }: Omit<NewReceipt, "id" | "on">): Settled {
  const { extra } = reading;
  const owedFees = expected.lateFee + expected.interest;
  if (answer === "open") {
    // The late fee and the interest are paid first. The discount waits for what settles the charge.
    const lateFee = Math.min(cents, expected.lateFee);
    const interest = Math.min(cents - lateFee, expected.interest);
    const pending = owedFees - lateFee - interest;
    return { ...NOTHING_SETTLED, lateFee, interest, pending };
  }
  const fees = extra > 0 && answer === "fee";
  // Forgiven fees were never charged: they do not lower what the charge itself is worth.
  const short = Math.max(0, expected.base - reading.punctual - cents);
  return {
    punctual: reading.punctual,
    lateFee: fees ? reading.lateFee : 0,
    interest: fees ? reading.interest : 0,
    forgiven: answer === "forgive" ? short : 0,
    excess: extra > 0 && !fees ? extra : 0,
    pending: 0,
  };
}

/** The same entries the server writes for this receipt, so what comes next is quoted over them. */
function recorded(
  account: Account,
  { receipt, settled }: { receipt: NewReceipt; settled: Settled },
): SettlementHistory {
  const { history } = account;
  const { id, on, cents, expected, answer } = receipt;
  const real = expectedOn(account, on);
  const before = real.lateFee - real.suggestedFee + real.interest - real.newInterest;
  const { lateFee, interest, pending } = settled;
  const charged = lateFee + interest + pending - before;
  const pendingFee = expected.lateFee - expected.suggestedFee;
  const newFee = answer === "open" ? expected.suggestedFee : Math.max(0, lateFee - pendingFee);
  const fee = Math.min(Math.max(0, charged), newFee);
  const typed = Math.max(0, charged) - fee;
  const recordedAt = nextRecordedAt(history);
  const fact = (amountCents: number, waives?: SettlementPayment["waives"]): SettlementPayment[] =>
    amountCents === 0
      ? []
      : [{ date: on, amountCents, sourceId: id, recordedAt, ...(waives ? { waives } : {}) }];
  const replaced = typed === real.newInterest ? 0 : real.newInterest;
  return {
    ...history,
    payments: [...history.payments, ...fact(cents - settled.excess)],
    principalAdjustments: [
      ...history.principalAdjustments,
      ...fact(-settled.punctual),
      ...fact(-settled.forgiven),
    ],
    postedInterest: [...history.postedInterest, ...fact(real.newInterest)],
    chargeAdjustments: [
      ...history.chargeAdjustments,
      ...fact(fee).map((row) => ({ ...row, mark: "lateFee" as const })),
      ...(replaced > 0 ? [...fact(typed), ...fact(-replaced, "newInterest")] : []),
      ...fact(Math.min(0, charged), "everything"),
    ],
    grantDates:
      settled.punctual > 0 && on > account.charge.due
        ? [...history.grantDates, on]
        : history.grantDates,
  };
}
function joined(a: Settled, b: Settled): Settled {
  return {
    punctual: a.punctual + b.punctual,
    lateFee: a.lateFee + b.lateFee,
    interest: a.interest + b.interest,
    forgiven: a.forgiven + b.forgiven,
    excess: a.excess + b.excess,
    // The newer payment already counted what the older one had left.
    pending: b.pending,
  };
}

export type NewReceipt = Receipt & {
  reading: ReceiptReading;
  answer: ReceiptAnswer | null;
  expected: Expected;
  /** First due date that takes the late fee and the interest of this payment as the agreement. */
  agreeFrom: string | null;
  /** For the charge that "charge it apart" creates. */
  apart: { id: string; description: string };
};

/** The ledger after this money: the charge, and whatever the answer sends somewhere else. */
export function withReceipt<T extends LedgerFacts>(
  ledger: T,
  charge: Charge,
  receipt: NewReceipt,
): T {
  const { id, on, cents, method, reading, answer, expected, agreeFrom, apart } = receipt;
  const account = accountOf(ledger, charge);
  if (!Number.isSafeInteger(cents) || cents <= 0 || !takesMoney(account)) return ledger;
  const settled = settledBy(receipt);
  const timelines = {
    ...ledger.timelines,
    [charge.id]: recorded(account, { receipt, settled }),
  };
  const paid: Charge = {
    ...charge,
    receipts: [...charge.receipts, { id, on, cents, method }],
    settled: joined(charge.settled ?? NOTHING_SETTLED, settled),
  };
  let { charges, enrollments } = ledger;
  charges = charges.map((row) => (row.id === charge.id ? paid : row));
  const enrollment = enrollmentOf(charge, enrollments);
  if (answer === "next" && enrollment) {
    ({ charges, enrollments } = withCredit({ charges, enrollments }, charge, reading.extra));
  }
  if (answer === "later")
    charges = [
      ...charges,
      {
        ...apart,
        kind: "OTHER",
        enrollmentId: charge.enrollmentId,
        due: on,
        cents: reading.missing,
        own: {},
        credits: [],
        receipts: [],
        settled: null,
        canceled: false,
        past: true,
      },
    ];
  if (agreeFrom !== null && enrollment) {
    let agreed = enrollment;
    const from = agreeFrom;
    if (settled.lateFee > 0)
      agreed = withTermFrom(agreed, { name: "lateFee", cents: settled.lateFee, from });
    const monthly = agreeableInterest(settled.interest, expected.days, charge.cents);
    if (monthly > 0) agreed = withTermFrom(agreed, { name: "interest", cents: monthly, from });
    enrollments = enrollments.map((item) => (item.id === enrollment.id ? agreed : item));
  }
  return { ...ledger, charges, enrollments, timelines };
}

/** Money above this charge goes to the next tuition, or waits in the enrollment to be given back. */
export function withCredit<T extends LedgerFacts>(ledger: T, charge: Charge, cents: number): T {
  const credit = { from: charge.id, cents };
  const next = nextCharge(ledger, charge);
  const add = <R extends { id: string; credits: Credit[] }>(rows: R[], id: string): R[] =>
    rows.map((row) => (row.id === id ? { ...row, credits: [...row.credits, credit] } : row));
  if (next) return { ...ledger, charges: add(ledger.charges, next.id) };
  return charge.enrollmentId
    ? { ...ledger, enrollments: add(ledger.enrollments, charge.enrollmentId) }
    : ledger;
}

/** The tuition that takes what was paid above this charge. */
export function nextCharge(ledger: LedgerFacts, charge: Charge): Charge | undefined {
  return charge.enrollmentId
    ? openTuition(ledger.charges, charge.enrollmentId).find(
        (row) => row.id !== charge.id && row.due > charge.due,
      )
    : undefined;
}

/** The charge as if nothing had come in, and without the credit its money had given to others. */
export function withoutReceipts<T extends LedgerFacts>(ledger: T, chargeId: string): T {
  const clean = withoutCreditsFrom(ledger, chargeId);
  return {
    ...clean,
    charges: clean.charges.map((row) =>
      row.id === chargeId ? { ...row, receipts: [], settled: null } : row,
    ),
  };
}

/**
 * A new charge that was already paid. The money is read as it would be on the charge itself, with
 * the usual answer for what the agreement does not explain.
 */
export function withPaidAddition<T extends LedgerFacts>(
  ledger: T,
  { chargeId, apart, ...receipt }: Receipt & { chargeId: string; apart: NewReceipt["apart"] },
): T {
  const charge = ledger.charges.find(({ id }) => id === chargeId);
  if (!charge) return ledger;
  const expected = expectedOn(accountOf(ledger, charge), receipt.on);
  const reading = readReceipt({
    expected,
    received: receipt.cents,
    typedFee: null,
    withoutFees: false,
  });
  const answer = reading.answers[0] ?? null;
  return withReceipt(ledger, charge, {
    ...receipt,
    apart,
    expected,
    reading,
    answer,
    agreeFrom: null,
  });
}
