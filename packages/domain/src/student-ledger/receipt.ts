import type { SettlementHistory } from "../settlement-corrections.js";
import {
  fitReceipt,
  lastFactDate,
  recordReceipt,
  recordRefund,
  settledFrom,
  type ReceiptChoice,
  type ReceiptRefusal,
} from "../settlement-receipt.js";
import { accountOf, balanceOf, nextRecordedAt, type Account } from "./account.js";
import {
  baseOf,
  enrollmentOf,
  expectedOn,
  monthlyInterest,
  openTuition,
  takesMoney,
  type Expected,
} from "./charges.js";
import { creditsGiven, withoutCreditsFrom } from "./credits.js";
import { sameFacts } from "./same-facts.js";
import { withTermFrom } from "./terms.js";
import {
  type Charge,
  type Credit,
  type LedgerEnrollment,
  type LedgerFacts,
  type Receipt,
  type Settled,
} from "./types.js";

/** What to do with the part of the money that the agreement does not explain. */
export type ReceiptAnswer = "lower" | "open" | "forgive" | "later" | "fee" | "next" | "keep";
/** The case the amount falls into; the screen has one sentence for each. */
export type ReadingCase =
  | "exact"
  | "early"
  | "between"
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

const UNUSUAL_SHARE = 0.2;
/**
 * So far above the charge that it is a slip, or money for something else: nobody guesses. It counts
 * from the full price with what is owed for the delay, since the price itself is never odd.
 */
function isUnusual({ base, lateFee, interest }: Expected, received: number): boolean {
  return received - (base + lateFee + interest) > base * UNUSUAL_SHARE;
}

const TENFOLD = 10;
const TIMES = [TENFOLD, TENFOLD * TENFOLD];
/** Ten times more or less than what was agreed, as when the comma is in the wrong place. */
export function commaSlip(
  { base, lateFee, interest, total }: Expected,
  received: number,
): { above: boolean; of: number } | null {
  const most = Math.max(base, base + lateFee + interest);
  const least = Math.min(base, total);
  if (received <= 0 || [base, total, most].includes(received)) return null;
  if (least > 0 && received > most && received >= least * TENFOLD) {
    const isLeast = received < base * TENFOLD || TIMES.some((times) => least * times === received);
    return { above: true, of: isLeast ? least : base };
  }
  return received * TENFOLD <= most ? { above: false, of: most } : null;
}

const EMPTY = { punctual: 0, lateFee: 0, interest: 0, missing: 0, extra: 0, ask: false };

/** Late, and more than the charge came in. */
function lateAbove({ expected, received, typedFee, withoutFees }: ReadingInput): ReceiptReading {
  const { base, lateFee, interest } = expected;
  const suggested = lateFee + interest;
  const above = received - base;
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
    ask: withoutFees || isUnusual(expected, received),
  };
}

function lateReading(input: ReadingInput): ReceiptReading {
  const { expected, received } = input;
  const { base, punctual, lateFee, interest } = expected;
  const suggested = lateFee + interest;
  const above = received - base;
  if (above > 0) return lateAbove(input);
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
    return {
      ...EMPTY,
      case: "above",
      extra: received - base,
      answers: ["next", "keep"],
      ask: isUnusual(expected, received),
    };
  if (received === base) return { ...EMPTY, case: punctual > 0 ? "full" : "exact", answers: [] };
  if (received === total) return { ...EMPTY, case: "early", punctual, answers: [] };
  // Neither the price nor what was agreed for paying on time: only the person knows what it is.
  if (received > total)
    return {
      ...EMPTY,
      case: "between",
      punctual,
      extra: received - total,
      answers: ["lower", "next"],
      ask: true,
    };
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
export function agreeableInterest(
  base: number,
  { interest, days }: { interest: number; days: number },
): number {
  // Without the days it counts, nobody can say how much it is by the month.
  if (days <= 0) return 0;
  const monthly = monthlyInterest(interest, days);
  return monthly <= base * UNUSUAL_MONTH ? monthly : 0;
}

/** By day, with a new one after those of the same day. */
const inOrder = (
  known: readonly Receipt[],
  { id, on, cents, method, forgivenTitle }: Receipt,
): Receipt[] =>
  [...known, { id, on, cents, method, ...(forgivenTitle && { forgivenTitle }) }].toSorted(
    (left, right) => left.on.localeCompare(right.on),
  );

type Posted = { history: SettlementHistory; settled: Settled };

/** The late fee and the interest this money is for, in what staff can decide about a payment. */
function choiceOf(
  account: Account,
  { on, reading, answer, expected }: NewReceipt,
): { choice: ReceiptChoice; waivedCents: number } {
  const real = expectedOn(account, on);
  const typed = (cents: number): number | undefined =>
    cents === real.newInterest ? undefined : cents;
  // The discount of a partial payment waits for the one that settles the charge.
  const grantsPunctuality =
    answer !== "open" && reading.punctual > 0 && on > account.charge.due ? true : undefined;
  if (answer === "open") {
    const { suggestedFee, newInterest } = expected;
    const choice = { lateFeeCents: suggestedFee, interestCents: typed(newInterest) };
    return { choice, waivedCents: 0 };
  }
  if (answer !== "fee")
    return { choice: { grantsPunctuality, forgivesCharges: true }, waivedCents: 0 };
  const recordedFee = real.lateFee - real.suggestedFee;
  const charged =
    reading.lateFee + reading.interest - recordedFee - real.interest + real.newInterest;
  const lateFeeCents = Math.min(Math.max(0, charged), Math.max(0, reading.lateFee - recordedFee));
  return {
    choice: { lateFeeCents, interestCents: typed(Math.max(0, charged) - lateFeeCents) },
    // Less than what was already recorded: the rest of it is given up.
    waivedCents: Math.max(0, -charged),
  };
}

/** With a lower discount in this charge alone, nothing is above it. */
function lowered(receipt: NewReceipt): NewReceipt {
  const { answer, reading } = receipt;
  if (answer !== "lower") return receipt;
  return { ...receipt, reading: { ...reading, punctual: lowerDiscount(reading), extra: 0 } };
}
/** The discount that explains an amount between the one agreed for paying on time and the price. */
export const lowerDiscount = ({ punctual, extra }: ReceiptReading): number => punctual - extra;

/** The books after this receipt, by the same functions that record it on the server. */
function posted(
  account: Account,
  asked: NewReceipt,
): (Posted & { refusal: null }) | { refusal: ReceiptRefusal } {
  const receipt = lowered(asked);
  const { id, on, cents, reading, answer, expected } = receipt;
  const { charge } = account;
  const recordedAt = nextRecordedAt(account.history);
  const { choice, waivedCents } = choiceOf(account, receipt);
  const waiver = { date: on, amountCents: -waivedCents, sourceId: id, recordedAt };
  const history: SettlementHistory =
    waivedCents === 0
      ? account.history
      : {
          ...account.history,
          chargeAdjustments: [
            ...account.history.chargeAdjustments,
            { ...waiver, waives: "everything" },
          ],
        };
  const excess = answer === "fee" ? 0 : reading.extra;
  const request = { history, date: on, amountCents: cents - excess, choice, recordedAt };
  const { priced, refusal } = fitReceipt(request);
  if (refusal) return { refusal };
  const forgivenCents =
    answer === "forgive" ? Math.max(0, expected.base - reading.punctual - cents) : 0;
  // Whoever paid in full did not take the discount; forgiving the rest gives it all the same.
  const discountCents = answer === "open" ? priced.quote.discountCents : reading.punctual;
  const after = recordReceipt(request, {
    priced: { ...priced, quote: { ...priced.quote, discountCents } },
    sourceId: id,
    forgivenCents,
  });
  const left = -balanceOf({ ...account, history: after });
  if (left > 0)
    return {
      refusal: {
        kind: "LEFT_OVER",
        receivedCents: cents - excess,
        leftOverCents: left,
        fitsCents: Math.max(0, cents - excess - left),
        through: lastFactDate(after),
      },
    };
  return {
    history: after,
    settled: settledFrom(after, inOrder(charge.receipts, receipt)),
    refusal: null,
  };
}

/**
 * What can still come in on a day. It is the price of that day, except when something was recorded
 * after it: then only what the later facts leave open can be received.
 */
export function receivableOn(
  account: Account,
  on: string,
): { expected: Expected; refusal: ReceiptRefusal | null } {
  const expected = expectedOn(account, on);
  const { history } = account;
  if (!on || lastFactDate(history) <= on) return { expected, refusal: null };
  const { priced, refusal } = fitReceipt({
    history,
    date: on,
    choice: { lateFeeCents: expected.suggestedFee },
    recordedAt: nextRecordedAt(history),
  });
  if (refusal) return { expected, refusal };
  const total = priced.quote.receivedCents;
  const discount = priced.quote.discountCents;
  const fees = Math.min(total, expected.lateFee + expected.interest);
  return {
    expected: { ...expected, total, punctual: discount, base: total + discount - fees },
    refusal: null,
  };
}

/** The last receipt that still holds money: one all given back stays listed, with nothing to take. */
export const lastHeld = ({ receipts }: Pick<Charge, "receipts">): Receipt | undefined =>
  receipts.findLast(({ cents }) => cents > 0);

/** Whether something else happened to the charge after that receipt, which depends on it. */
export function hasLaterFacts(account: Account): boolean {
  const { charge, history } = account;
  const last = lastHeld(charge) ?? charge.receipts.at(-1);
  if (!last) return false;
  if (last !== charge.receipts.at(-1)) return true;
  const own = history.payments.find(({ sourceId }) => sourceId === last.id);
  const { chargeAdjustments, postedInterest, suspensions } = history;
  return (
    lastFactDate(history) > last.on ||
    [...chargeAdjustments, ...postedInterest].some(({ mark }) => mark === "correction") ||
    suspensions.some(
      ({ date, recordedAt }) => date === last.on && (recordedAt ?? "") > (own?.recordedAt ?? ""),
    )
  );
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

/** The charge that asks apart for what a payment left missing. */
function chargedApart(
  { enrollmentId }: Charge,
  { apart, on, reading }: Pick<NewReceipt, "apart" | "on" | "reading">,
): Charge {
  return {
    ...apart,
    kind: "OTHER",
    enrollmentId,
    due: on,
    cents: reading.missing,
    own: {},
    credits: [],
    receipts: [],
    settled: null,
    canceled: false,
    past: true,
  };
}

/** The late fee and the interest of this payment as the agreement from a date on. */
function agreedFrom(
  enrollment: LedgerEnrollment,
  input: { from: string; base: number; reading: ReceiptReading; days: number },
): LedgerEnrollment {
  const { from, base, reading, days } = input;
  const agreed =
    reading.lateFee > 0
      ? withTermFrom(enrollment, { name: "lateFee", cents: reading.lateFee, from })
      : enrollment;
  const monthly = agreeableInterest(base, { interest: reading.interest, days });
  return monthly > 0 ? withTermFrom(agreed, { name: "interest", cents: monthly, from }) : agreed;
}

/** The ledger after this money: the charge, and whatever the answer sends somewhere else. */
export function withReceipt<T extends LedgerFacts>(
  ledger: T,
  { charge, ...receipt }: NewReceipt & { charge: Charge },
): T {
  const { on, cents, reading, answer, expected, agreeFrom } = receipt;
  const account = accountOf(ledger, charge);
  if (!Number.isSafeInteger(cents) || cents <= 0 || !takesMoney(account)) return ledger;
  const books = posted(account, receipt);
  if (books.refusal) return ledger;
  const { settled } = books;
  const timelines = { ...ledger.timelines, [charge.id]: books.history };
  const paid: Charge = {
    ...charge,
    receipts: inOrder(charge.receipts, receipt),
    settled,
  };
  let { charges, enrollments } = ledger;
  charges = charges.map((row) => (row.id === charge.id ? paid : row));
  const enrollment = enrollmentOf(charge, enrollments);
  if (answer === "next" && enrollment) {
    ({ charges, enrollments } = withCredit(
      { charges, enrollments },
      { charge, cents: reading.extra, on },
    ));
  }
  if (answer === "later") charges = [...charges, chargedApart(charge, receipt)];
  if (agreeFrom !== null && enrollment) {
    const agreed = agreedFrom(enrollment, {
      from: agreeFrom,
      base: charge.cents,
      reading,
      days: expected.days,
    });
    enrollments = enrollments.map((item) => (item.id === enrollment.id ? agreed : item));
  }
  return { ...ledger, charges, enrollments, timelines };
}

/** Money above a charge, and the day it came in. */
type Above = { charge: Charge; cents: number; on: string };
/**
 * The tuitions that money above this charge reaches, each up to what it is worth: the ones after
 * it and, when it was paid ahead, the ones still to come before it.
 */
export function creditShares(
  ledger: LedgerFacts,
  { charge, cents, on }: Above,
): { shares: { charge: Charge; cents: number }[]; left: number } {
  const enrollment = enrollmentOf(charge, ledger.enrollments);
  if (!enrollment) return { shares: [], left: cents };
  let left = cents;
  const shares = openTuition(ledger.charges, enrollment.id).flatMap((row) => {
    if (row.id === charge.id || (row.due <= charge.due && row.due < on)) return [];
    const share = Math.min(left, baseOf(row, enrollment));
    left -= share;
    return share > 0 ? [{ charge: row, cents: share }] : [];
  });
  return { shares, left };
}

/** What the next tuitions do not take waits in the enrollment to be given back. */
export function withCredit<T extends LedgerFacts>(ledger: T, above: Above): T {
  const { charge } = above;
  const enrollment = enrollmentOf(charge, ledger.enrollments);
  if (!enrollment) return ledger;
  const { shares, left } = creditShares(ledger, above);
  const taken = new Map(shares.map((share) => [share.charge.id, share.cents]));
  const add = <R extends { credits: Credit[] }>(row: R, share: number): R => ({
    ...row,
    credits: [...row.credits, { from: charge.id, cents: share }],
  });
  return {
    ...ledger,
    charges: ledger.charges.map((row) => {
      const share = taken.get(row.id);
      return share ? add(row, share) : row;
    }),
    enrollments: ledger.enrollments.map((row) =>
      left > 0 && row.id === enrollment.id ? add(row, left) : row,
    ),
  };
}

/** Why this money cannot be written down as it is; null when it can. */
export function receiptRefusal(
  ledger: LedgerFacts,
  { charge, ...receipt }: NewReceipt & { charge: Charge },
): ReceiptRefusal | null {
  return posted(accountOf(ledger, charge), receipt).refusal;
}

/** The charge before its last receipt with money, and without the credit it had given to others. */
export function withoutLastReceipt<T extends LedgerFacts>(ledger: T, chargeId: string): T {
  const clean = withoutCreditsFrom(ledger, chargeId);
  const charge = clean.charges.find(({ id }) => id === chargeId);
  if (!charge) return ledger;
  const last = lastHeld(charge) ?? charge.receipts.at(-1);
  const receipts = charge.receipts.filter((row) => row !== last);
  const before: Charge = { ...charge, receipts, settled: null };
  const { history } = accountOf(clean, before);
  const settled = receipts.length > 0 ? settledFrom(history, receipts) : null;
  const after = {
    ...clean,
    charges: clean.charges.map((row) => (row === charge ? { ...before, settled } : row)),
  };
  return withOlderCredit(after, { before: ledger, charge, on: receipts.at(-1)?.on ?? "" });
}

type Unmatched = Readonly<Record<string, Pick<Charge, "cents" | "own">>>;
/** What charges that lost all their receipts are worth, by what the ledger says of them. */
export function withoutImported<T extends { charges: Charge[] }>(
  facts: T,
  before: { charges: readonly Charge[]; details: { unmatched?: Unmatched | undefined } },
): T {
  const { unmatched } = before.details;
  if (!unmatched) return facts;
  const known = new Map(before.charges.map((row) => [row.id, row]));
  const lostAll = (row: Charge): boolean => {
    const was = known.get(row.id);
    return (
      was !== undefined &&
      was.receipts.length > 0 &&
      row.receipts.length === 0 &&
      was.cents === row.cents &&
      sameFacts(was.own, row.own)
    );
  };
  return {
    ...facts,
    charges: facts.charges.map((row) => {
      const plain = unmatched[row.id];
      return plain && lostAll(row) ? { ...row, ...plain } : row;
    }),
  };
}

/** What an older receipt had above the charge goes back to where it was. */
function withOlderCredit<T extends LedgerFacts>(
  ledger: T,
  { before, charge, on }: { before: LedgerFacts; charge: Charge; on: string },
): T {
  const settled = ledger.charges.find(({ id }) => id === charge.id)?.settled;
  const given = creditsGiven(before).get(charge.id) ?? 0;
  const cents = Math.min(given, settled?.excess ?? 0);
  return cents > 0 ? withCredit(ledger, { charge, cents, on }) : ledger;
}

/** What a receipt still has on its own charge; the rest of it went somewhere else. */
function heldBy(history: SettlementHistory, receiptId: string): number {
  const own = (rows: SettlementHistory["payments"]): number =>
    rows
      .filter(({ sourceId }) => sourceId === receiptId)
      .reduce((sum, { amountCents }) => sum + amountCents, 0);
  return own(history.payments) - own(history.refunds);
}

/** The one that was chosen, or the last that has any money. */
function receiptToReturn(
  charge: Charge | undefined,
  receiptId: string | undefined,
): Receipt | undefined {
  if (!charge) return undefined;
  return receiptId === undefined
    ? lastHeld(charge)
    : charge.receipts.find(({ id }) => id === receiptId);
}

/**
 * Money of a receipt given back on a day: all that is left in the last one that has any, unless
 * told otherwise. The receipt stays, because it was no mistake: its late fee and its interest are
 * owed again, not forgiven. The credit it had given to others goes back first, so a part that does
 * not cover it cannot be told here.
 */
export function givenBack<T extends LedgerFacts>(
  ledger: T,
  {
    chargeId,
    on,
    cents,
    receiptId,
  }: { chargeId: string; on: string; cents?: number; receiptId?: string },
): T {
  const charge = ledger.charges.find(({ id }) => id === chargeId);
  const receipt = receiptToReturn(charge, receiptId);
  if (!charge || !receipt) return ledger;
  const { history } = accountOf(ledger, charge);
  const held = heldBy(history, receipt.id);
  const elsewhere = receipt.cents - held;
  const back = cents ?? receipt.cents;
  if (back <= 0 || back > receipt.cents || back < elsewhere) return ledger;
  const after = recordRefund(history, {
    sourceId: receipt.id,
    date: on,
    amountCents: back - elsewhere,
    recordedAt: nextRecordedAt(history),
  });
  const receipts = charge.receipts.map((row) =>
    row === receipt ? { ...row, cents: row.cents - back } : row,
  );
  if (elsewhere === 0) return withBack(ledger, { charge, receipts, history: after });
  const clean = withBack(withoutCreditsFrom(ledger, chargeId), {
    charge,
    receipts,
    history: after,
  });
  const older = charge.receipts[charge.receipts.indexOf(receipt) - 1];
  return withOlderCredit(clean, { before: ledger, charge, on: older?.on ?? "" });
}

function withBack<T extends LedgerFacts>(
  ledger: T,
  { charge, receipts, history }: Pick<Account, "charge" | "history"> & { receipts: Receipt[] },
): T {
  const settled = settledFrom(history, receipts);
  return {
    ...ledger,
    timelines: { ...ledger.timelines, [charge.id]: history },
    charges: ledger.charges.map((row) =>
      row.id === charge.id ? { ...row, receipts, settled } : row,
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
  return withReceipt(ledger, {
    charge,
    ...receipt,
    apart,
    expected,
    reading,
    answer,
    agreeFrom: null,
  });
}
