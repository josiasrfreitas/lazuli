import { expectedOn, forgiveCharges, giveMoreTime } from "./charges.js";
import { recharged } from "./recharge.js";
import { readReceipt, withReceipt } from "./receipt.js";
import { accountOf, balanceOf } from "./account.js";
import { takeTimeBack } from "./redate.js";
import { sameFacts } from "./same-facts.js";
import { termsAt } from "./terms.js";
import { TERM_NAMES, type Charge, type LedgerFacts, type TermName } from "./types.js";

/** The side of a change that is undone, or redone, and the one it goes back to. */
export type Flip = {
  left: Charge;
  to: Charge;
  /** The contract gave new terms since then to what was unpaid on this date. */
  isReached: boolean;
};
type Own = Charge["own"];

/** The charge without what a change of terms works out again by itself. */
function apartFromTerms({ own, extended, settled, ...charge }: Charge): object {
  const { owed: _owed, ...agreed } = extended ?? { owed: 0 };
  const { interest: _interest, lateFee: _fee, pending: _pending, ...divided } = settled ?? {};
  // A discount for any day is part of the amount, and no term of the contract's edition.
  return { ...charge, discount: own.discount ?? 0, agreed, divided };
}

/** Whether only late fee, interest or the discount for paying on time are others by now. */
export const onlyTermsMoved = (now: Charge, left: Charge): boolean =>
  sameFacts(apartFromTerms(now), apartFromTerms(left));

/** Interest and the discount for paying on time are a share of the amount; a late fee is not. */
const follows = (name: TermName): boolean => name === "interest" || name === "punctuality";

/** Paid or canceled when the contract was edited, it kept old terms that it only had for being so. */
function restated(ledger: LedgerFacts, { to, isReached }: Flip): Own | null {
  const now = rowOf(ledger, to.id);
  const enrollment = ledger.enrollments.find(({ id }) => id === to.enrollmentId);
  const wasClosed = now.canceled || balanceOf(accountOf(ledger, now)) <= 0;
  const isOpen = !to.canceled && balanceOf(accountOf(put(ledger, to), to)) > 0;
  if (!isReached || !wasClosed || !isOpen || to.kind !== "TUITION" || !enrollment?.monthly)
    return null;
  const terms = termsAt(enrollment, to.due);
  const share = (cents: number | null): number | null =>
    cents && Math.round((cents * to.cents) / enrollment.monthly!);
  return {
    ...(to.own.discount !== undefined && { discount: to.own.discount }),
    lateFee: terms.lateFee,
    interest: share(terms.interest),
    punctuality: share(terms.punctuality),
  };
}

/** The terms of today, except where the change itself had moved one. */
function ownNow(now: Charge, { left, to }: Flip): Own {
  const own: Own = {};
  for (const name of TERM_NAMES) {
    const kept = now.own[name];
    const isOfToday = left.own[name] === to.own[name] && kept !== left.own[name];
    const value =
      isOfToday && kept && follows(name) && now.cents > 0
        ? Math.round((kept * to.cents) / now.cents)
        : kept;
    const chosen = isOfToday ? value : to.own[name];
    if (chosen !== undefined) own[name] = chosen;
  }
  return own;
}

const rowOf = ({ charges }: LedgerFacts, id: string): Charge =>
  charges.find((row) => row.id === id)!;
const put = <T extends LedgerFacts>(ledger: T, charge: Charge): T => ({
  ...ledger,
  charges: ledger.charges.map((row) => (row.id === charge.id ? charge : row)),
});

type Extended = Charge["extended"];
const sameAgreement = (left: Extended, right: Extended): boolean =>
  (left?.on ?? null) === (right?.on ?? null) && (left?.forgiven ?? 0) === (right?.forgiven ?? 0);

/** What an agreement gave up beyond what it already had on the other side, when it is the same. */
function forgivenBeyond(before: Extended, agreement: NonNullable<Extended>): number {
  const known = before?.on === agreement.on ? (before.forgiven ?? 0) : 0;
  return (agreement.forgiven ?? 0) - known;
}

/** The agreement goes or comes back, with what the delay costs under the terms of today. */
function agreed<T extends LedgerFacts>(ledger: T, { left, to }: Flip): T {
  const row = rowOf(ledger, to.id);
  const { extended } = to;
  if (left.due === to.due && sameAgreement(left.extended, extended)) return ledger;
  if (!extended || (left.extended && left.extended.on > extended.on))
    return takeTimeBack(ledger, { charge: row, back: to.due });
  const next =
    left.due === to.due
      ? ledger
      : giveMoreTime(ledger, { charge: row, due: to.due, today: extended.on });
  const cents = forgivenBeyond(left.extended, extended);
  if (cents < 0) return takeTimeBack(ledger, { charge: row, back: to.due });
  return cents === 0
    ? next
    : forgiveCharges(next, { charge: rowOf(next, to.id), cents, today: extended.on });
}

/** What came in for it is less than all it was worth, and nothing was given up nor left over. */
function isOwed({ cents: worth, own, receipts, settled }: Charge): boolean {
  if (!settled || settled.excess + settled.forgiven + settled.punctual !== 0) return false;
  return (
    receipts.reduce((sum, { cents }) => sum + cents, 0) <
    worth - (own.discount ?? 0) + settled.lateFee + settled.interest + settled.pending
  );
}

/** The receipts of the side it goes back to, divided under the terms of today while it is owed. */
function received<T extends LedgerFacts>(ledger: T, { left, to }: Flip): T {
  const row = rowOf(ledger, to.id);
  if (sameFacts(left.receipts, to.receipts)) {
    const isSame = left.cents === to.cents || row.receipts.length === 0;
    return isSame ? ledger : recharged(ledger, { id: to.id, isRedated: false }).ledger;
  }
  const { receipts, settled, credits } = to;
  const known = new Set(row.receipts.map(({ id }) => id));
  const receipt = receipts.find(({ id }) => !known.has(id));
  const back = put(ledger, { ...row, receipts, settled, credits });
  const isGivenBack = receipts.some(
    ({ id, cents }) => cents < (row.receipts.find((held) => held.id === id)?.cents ?? 0),
  );
  // Money given back charges nobody again: its receipts keep how they were divided.
  if (!receipt) return isGivenBack ? back : recharged(back, { id: to.id, isRedated: false }).ledger;
  const isShort = receipts.length === row.receipts.length + 1 && receipt.cents > 0 && isOwed(to);
  // What was settled keeps how its money was divided.
  if (!isShort) return back;
  const expected = expectedOn(accountOf(ledger, row), receipt.on);
  const reading = readReceipt({
    expected,
    received: receipt.cents,
    typedFee: null,
    withoutFees: false,
  });
  if (!reading.answers.includes("open")) return back;
  return withReceipt(ledger, {
    charge: row,
    ...receipt,
    reading,
    expected,
    answer: "open",
    agreeFrom: null,
    apart: { id: receipt.id, description: "" },
  });
}

/**
 * Takes one charge back to a side of a change after the terms of its contract became others: what
 * the change did goes back, and late fee, interest and discounts follow the terms of today.
 */
export function rebased<T extends LedgerFacts>(ledger: T, flip: Flip): T {
  const { to } = flip;
  const now = rowOf(ledger, to.id);
  const { due, extended, receipts, settled, credits } = now;
  const own = restated(ledger, flip) ?? ownNow(now, flip);
  const start = put(ledger, { ...to, own, due, extended, receipts, settled, credits });
  const next = received(agreed(start, flip), flip);
  const row = rowOf(next, to.id);
  return put(next, { ...row, due: to.due, credits: to.credits });
}
