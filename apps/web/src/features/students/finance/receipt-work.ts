import { formatDateOnlyBR as date } from "~/lib/format";
import {
  accountOf,
  byDate,
  creditShares,
  enrollmentOf,
  feesToAgree,
  hasReceipt,
  isPartial,
  isWeekendDelay,
  overdueReached,
  readReceipt,
  receiptRefusal,
  receivableOn,
  surplusOf,
  surplusTargets,
  withAllFreeCredit,
  withReceipt,
  withSpreadReceipt,
  type AgreedFees,
  type Charge,
  type Expected,
  type LedgerEnrollment,
  type LedgerFacts,
  type Receipt,
  type ReceiptReading,
  type Spread,
} from "@lazuli/domain/student-ledger";
import type { ReceiptRefusal } from "@lazuli/domain";
import type { PayerOpenCharge } from "@lazuli/validators";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { cardTerms, paymentFacts, type CardTerms, type FactsTyped } from "./payment-facts";
import type { usePayerCharges } from "./payer-charges";
import type { PanelAnswer } from "./reading";
import type { Ledger, LedgerExtras } from "./use-ledger-saving";

export const USUAL_METHOD = "PIX";
export type Named = { id: "fees" | "base" | "on-time"; label: string; cents: number };
export type Part = "fee" | "interest";
const FIRST_TARGET = 2;
const NONE: string[] = [];
export type Typed = {
  on: string;
  /** Counts only once `touched`; until then the amount is the one expected for the day. */
  amount: number | null;
  touched: boolean;
  method: string | null;
  /** Late fee and interest typed while the amount follows them; null is what was agreed. */
  fee: number | null;
  interest: number | null;
  /** The amount was typed and rules: one of the two takes from the other. */
  split: { of: Part; cents: number } | null;
  /** The amount with fees was chosen, so there is something to preview. */
  fees: boolean;
  picked: PanelAnswer | null;
  /** What the discount of what did not come in is called, and why it was given. */
  title: string;
  reason: string;
  /** Null while the person leaves it to the overdue ones. */
  elsewhere: readonly string[] | null;
  withoutFees: boolean;
  onTime: boolean;
  withCredit: boolean;
  /** The late fee and the interest typed are also agreed for the next installments. */
  agree: boolean;
} & FactsTyped;
/** The amounts that make sense for that day, so nobody has to do the math. */
function likely(
  { base, punctual, total }: Expected,
  { withFees, typed, rest }: { withFees: number; typed: boolean; rest: boolean },
): Named[] {
  const list: Named[] = [];
  const fees = typed || total > base;
  if (fees) list.push({ id: "fees", label: copyPt.ledgerWithFees, cents: withFees });
  // What is left after another receipt is not the full amount.
  const whole = rest ? copyPt.ledgerWithoutDiscount : copyPt.ledgerFullAmount;
  list.push({ id: "base", label: fees ? copyPt.ledgerWithoutFees : whole, cents: base });
  if (punctual > 0)
    list.push({ id: "on-time", label: copyPt.ledgerWithDiscount, cents: base - punctual });
  return list.length > 1 ? list : [];
}
/** The same money on several charges is one payment, whoever the students are. */
function extrasOf(input: {
  spread: Spread<LedgerFacts> | null;
  facts: ReturnType<typeof paymentFacts>;
  proof: File | null;
  id: string;
  /** A correction says again who made the Pix, even to say that it was nobody else. */
  again: boolean;
  parts: readonly { chargeId: string; receiptId: string }[];
  rows: readonly PayerOpenCharge[];
  newId: (index: number) => string;
}): LedgerExtras | undefined {
  const { spread, facts, proof, id, again, parts, rows, newId } = input;
  if (!spread && !facts && !proof && !again) return undefined;
  const { others = [], shares = [] } = spread ?? {};
  const used = parts.filter(({ chargeId }) => shares.some(({ charge }) => charge.id === chargeId));
  const receiptIds = [id, ...used.map(({ receiptId }) => receiptId)];
  const paymentId = newId(FIRST_TARGET + parts.length);
  const sent = others.flatMap(({ id: chargeId, receipts, settled }) => {
    const version = rows.find(({ charge }) => charge.id === chargeId)?.version;
    const receipt = receipts.find((row) => receiptIds.includes(row.id));
    return version && receipt && settled ? [{ chargeId, version, receipt, settled }] : [];
  });
  return {
    payments: [{ id: paymentId, receiptIds, ...facts }],
    ...(spread && { others: sent }),
    ...(proof && { proof: { paymentId, file: proof } }),
  };
}

export type Start = {
  ledger: Ledger;
  saved: Charge;
  editing: boolean;
  today: string;
  /** The ledger that the receipt is registered over: without it, when it is being corrected. */
  read: Ledger;
  /** The receipt being corrected. */
  last: Receipt | undefined;
  /** The late fee and the interest that came with it. */
  had: Pick<Typed, Part> | null;
  /** The one-off discount that it gave. */
  gave: number;
  usual: string | null;
  first: Typed;
};
type Books = {
  credit: number;
  usesCredit: boolean;
  /** With the credit in it, when it is used. */
  base: Ledger;
  charge: Charge;
  enrollment: LedgerEnrollment | undefined;
  weekend: boolean;
  expected: Expected;
  dayRefusal: ReceiptRefusal | null;
};
function booksOf({ read, saved, editing, today }: Start, value: Typed): Books {
  const credited = withAllFreeCredit(read, { to: saved.id, today });
  const credit = editing ? 0 : credited.used;
  const usesCredit = value.withCredit && credit > 0;
  const base = usesCredit ? credited.ledger : read;
  const charge: Charge = base.charges.find(({ id }) => id === saved.id) ?? saved;
  const weekend = isWeekendDelay(charge.due, value.on);
  // The money keeps its real day; only the account is made as if it were the due date.
  const { expected, refusal: dayRefusal } = receivableOn(
    accountOf(base, charge),
    weekend && value.onTime ? charge.due : value.on,
  );
  const enrollment = enrollmentOf(charge, base.enrollments);
  return { credit, usesCredit, base, charge, enrollment, weekend, expected, dayRefusal };
}

type Fees = {
  /** There is a late fee or interest to speak of. */
  charged: boolean;
  typedFees: boolean;
  fee: number;
  withFees: number;
};
function feesFor(expected: Expected, value: Typed): Fees {
  // On time there is no late fee to speak of; what was typed waits for a day that has it.
  const charged = expected.late || expected.lateFee + expected.interest > 0;
  const typedFees = charged && (value.fee !== null || value.interest !== null);
  const fee = value.fee ?? expected.lateFee;
  const withFees = typedFees
    ? expected.base + fee + (value.interest ?? expected.interest)
    : expected.total;
  return { charged, typedFees, fee, withFees };
}

type Divided = {
  /** The fees typed, when they ask for more than what came in. */
  over: Typed["split"];
  splitFee: number | null;
};
function dividedOf({ split, touched }: Typed, above: number): Divided {
  if (!split) return { over: null, splitFee: null };
  return {
    over: touched && above > 0 && split.cents > above ? split : null,
    splitFee: split.of === "fee" ? split.cents : Math.max(0, above - split.cents),
  };
}

type Amount = Fees &
  Pick<Divided, "over"> & {
    names: Named[];
    follows: boolean;
    cents: number | null;
    withoutFees: boolean;
    reading: ReceiptReading;
    /** The amount says it all: nothing to ask. */
    matched: boolean;
    surplus: number;
  };
const isWithoutFees = ({ withoutFees, touched, amount }: Typed, { total }: Expected): boolean =>
  withoutFees && touched && amount !== total;
function amountOf({ expected, charge }: Books, value: Typed): Amount {
  const { touched, amount } = value;
  const fees = feesFor(expected, value);
  const { fee, withFees, typedFees } = fees;
  const names = likely(expected, { withFees, typed: typedFees, rest: hasReceipt(charge) });
  // Whoever chose the amount with fees changes it by them; whoever typed an amount rules them.
  const follows = !touched && names[0]?.id === "fees";
  const cents = touched ? amount : withFees;
  const received = cents ?? 0;
  const withoutFees = isWithoutFees(value, expected);
  const { over, splitFee } = dividedOf(value, Math.max(0, received - expected.base));
  const typedFee = follows ? fee : splitFee;
  const reading = readReceipt({ expected, received, typedFee, withoutFees });
  const matched = follows || names.some((name) => name.cents === cents);
  // Below the price it is no surplus for other charges, only a doubt about the discount.
  const isBeyond = !follows && reading.extra > 0 && reading.case !== "between";
  const surplus = isBeyond ? surplusOf(expected, { cents: received, withoutFees }) : 0;
  return { ...fees, over, names, follows, cents, withoutFees, reading, matched, surplus };
}

type Payer = ReturnType<typeof usePayerCharges>;
type Typing = Start & Books & Amount & { value: Typed; payer: Payer };
type Reached = {
  targets: ReturnType<typeof surplusTargets>;
  /** Overdue charges that the surplus reaches. */
  late: readonly string[];
};
function reachedBy({
  base,
  charge,
  value,
  today,
  payer,
  surplus,
  follows,
  reading,
}: Typing): Reached {
  const { on } = value;
  const targets =
    surplus > 0
      ? surplusTargets(base, { except: charge.id, on, surplus, outside: payer.books })
      : [];
  // Nobody pays ahead while something is late. A little above a late charge is its own late fee.
  const late =
    !follows && (reading.case === "above" || reading.ask)
      ? overdueReached(base, { except: charge.id, on, today, surplus })
      : NONE;
  return { targets, late };
}
function answersOf({ answers }: ReceiptReading, { targets, late }: Reached): PanelAnswer[] {
  if (late.length > 0) return ["elsewhere", ...answers];
  return targets.length > 0 ? [...answers, "elsewhere"] : [...answers];
}

/**
 * Corrected with the same amount, a receipt keeps the answer it was registered with. One that left
 * something open answered neither, as a part paid late whose day was wrong, so it is asked.
 */
function answeredBefore({
  editing,
  ledger,
  last,
  saved,
  cents,
  reading,
}: Typing): PanelAnswer | null {
  if (!editing || reading.case !== "between" || cents !== last?.cents) return null;
  if ((saved.settled?.excess ?? 0) > 0) return "next";
  return isPartial(accountOf(ledger, saved)) ? null : "lower";
}

type Answering = Pick<Reached, "targets"> & {
  answers: PanelAnswer[];
  answer: PanelAnswer | null;
  /** The amount leaves it to the person to say what it is. */
  asks: boolean;
  /** The other charges that take the surplus, in order. */
  taking: Charge[];
};
function answeringOf(typing: Typing): Answering {
  const { value, reading, follows } = typing;
  const reached = reachedBy(typing);
  const { targets, late } = reached;
  const answers = answersOf(reading, reached);
  // With the fees of the agreement there is nothing to choose, whatever was before.
  const chosen =
    reading.case === "late-agreed" ? undefined : answers.find((id) => id === value.picked);
  const asks = reading.ask && !follows;
  const usual = asks && late.length === 0 ? answeredBefore(typing) : (answers[0] ?? null);
  const answer = follows && reading.extra > 0 ? "fee" : (chosen ?? usual);
  const wanted = value.elsewhere ?? late;
  const taking = byDate(targets.map((target) => target.charge)).filter(({ id }) =>
    wanted.includes(id),
  );
  return { targets, answers, answer, asks, taking };
}

type Standing = {
  factsOpen: boolean;
  onlySplit: boolean;
  filled: boolean;
  onlyCredit: boolean;
  undecided: boolean;
};
/**
 * A correction that changes no money leaves the card and the Pix as they were. Another title alone
 * is saved without them, so the times of the card are not asked for nor sent again.
 */
const isAnother = ({ editing, last, value, cents }: Typing): boolean =>
  !editing || value.on !== last?.on || value.method !== last.method || (cents ?? 0) !== last.cents;
/** The books keep late fee and interest as one sum, so another division alone would not be saved. */
const isOnlySplit = ({ editing, had, reading }: Typing): boolean =>
  editing && had !== null && reading.extra > 0 && reading.lateFee !== had.fee;
/** Money of a day that has not come yet is not accepted, so nothing is previewed for it. */
const isFilled = ({ cents, value: { on }, today }: Typing): boolean =>
  cents !== null && cents > 0 && on !== "" && on <= today;
function standingOf(typing: Typing & Answering): Standing {
  const { cents, usesCredit, asks, answer, over, taking } = typing;
  const factsOpen = isAnother(typing);
  const onlySplit = !factsOpen && isOnlySplit(typing);
  return {
    factsOpen,
    onlySplit,
    filled: isFilled(typing),
    // The credit alone may be all there is to register.
    onlyCredit: usesCredit && !cents,
    undecided:
      (asks && answer === null) ||
      (over !== null && answer === "fee") ||
      onlySplit ||
      (answer === "elsewhere" && taking.length === 0),
  };
}

/** What was typed as fees, when it can also be the agreement of the installments still to come. */
function agreeableOf({
  base,
  charge,
  reading,
  expected,
  value,
  answer,
  today,
  editing,
}: Typing & Answering): AgreedFees | null {
  // An amount written by hand rules: what was typed before it no longer says anything.
  const typed = value.touched ? value.split : (value.fee ?? value.interest);
  if (editing || typed === null || answer !== "fee") return null;
  return feesToAgree(base, { charge, reading, expected, from: today });
}

/** What did not come in is let go; keeping the discount for paying in time is another thing. */
export const isOneOff = ({ reading, answer }: Pick<Decided, "reading" | "answer">): boolean =>
  reading.case === "short" && answer === "forgive";
type Decided = Typing &
  Answering &
  Standing & {
    /** Offered, and only done when `value.agree` says so. */
    agreeable: AgreedFees | null;
    newId: (index: number) => string;
  };
type Money = Omit<Parameters<typeof withReceipt>[1], "charge" | "reading" | "answer" | "agreeFrom">;
const moneyOf = ({ last, newId, value, cents, expected, charge, ...read }: Decided): Money => ({
  // A corrected receipt is still the same one, with its proofs and its history.
  id: last?.id ?? newId(0),
  on: value.on,
  cents: cents ?? 0,
  method: value.method,
  ...(isOneOff(read) && value.title.trim() && { forgivenTitle: value.title.trim() }),
  expected,
  apart: { id: newId(1), description: formatMessage(copyPt.ledgerFeesOf, date(charge.due)) },
});

type Payment = {
  byCard: boolean;
  card: CardTerms | null;
  noFee: boolean;
  extras: LedgerExtras | undefined;
};
/** What is said of the payment beside the money itself. */
function paymentOf(
  decided: Decided,
  { spread, parts, id }: Pick<Parameters<typeof extrasOf>[0], "spread" | "parts" | "id">,
): Payment {
  const { ledger, value, saved, factsOpen, editing, payer, newId } = decided;
  const { method, thirdParty, proof } = value;
  const planned = ledger.details.planned[saved.id];
  const byCard = ledger.methods.some(({ code, credit }) => code === method && credit);
  const card =
    byCard && factsOpen
      ? cardTerms(value, { planned, cardFees: ledger.cardFees, parts: paidBy(decided, spread) })
      : null;
  const byPix = method === USUAL_METHOD;
  const facts = factsOpen ? paymentFacts({ thirdParty: byPix ? thirdParty : null }, card) : null;
  const extras = extrasOf({
    spread,
    facts,
    id,
    parts,
    newId,
    proof: proof?.file ?? null,
    again: editing && factsOpen,
    rows: payer.rows,
  });
  return { byCard, card, noFee: lacksFee(card), extras };
}
/** The part of the money that each charge gets. */
function paidBy(
  { charge, cents }: Decided,
  spread: Spread<LedgerFacts> | null,
): { charge: Charge; cents: number }[] {
  const shares = spread?.shares ?? [];
  const elsewhere = shares.reduce((sum, share) => sum + share.cents, 0);
  return [{ charge, cents: Math.max(0, (cents ?? 0) - elsewhere) }, ...shares];
}
const lacksFee = (card: CardTerms | null): boolean => Boolean(card?.fee && !card.fee.command);

type Registered = Payment & {
  spread: Spread<Ledger> | null;
  refusal: ReceiptRefusal | null;
  next: Ledger | null;
};
/** The ledger with the money in it, or why the books do not take it. */
function registeredOf(decided: Decided): Registered {
  const { base, charge, answer, taking, filled, withoutFees, payer, newId } = decided;
  const money = moneyOf(decided);
  const parts = taking.map(({ id: chargeId }, index) => ({
    chargeId,
    receiptId: newId(FIRST_TARGET + index),
  }));
  const spread =
    filled && answer === "elsewhere"
      ? withSpreadReceipt(base, {
          charge,
          ...money,
          withoutFees,
          targets: parts,
          outside: payer.books,
        })
      : null;
  const { refusal, direct } = directOf(decided, money);
  const { extras, ...payment } = paymentOf(decided, { spread, parts, id: money.id });
  const alone = decided.onlyCredit ? base : null;
  return {
    ...payment,
    extras: decided.onlyCredit ? undefined : extras,
    spread,
    refusal,
    next: refusal ? null : (spread?.ledger ?? direct ?? alone),
  };
}
/** All of the money on this charge, unless it also goes somewhere else. */
function directOf(
  { base, charge, reading, answer, filled, undecided, value, dayRefusal, ...rest }: Decided,
  money: Money,
): { refusal: ReceiptRefusal | null; direct: Ledger | null } {
  const known = value.touched ? null : dayRefusal;
  if (!filled || answer === "elsewhere") return { refusal: known, direct: null };
  const agreeFrom = rest.agreeable && value.agree ? rest.today : null;
  const receipt = { charge, ...money, reading, answer, agreeFrom };
  return {
    refusal: known ?? (undecided ? null : receiptRefusal(base, receipt)),
    direct: withReceipt(base, receipt),
  };
}

export type Work = Decided & Registered;
/** What was typed, read step by step: the day, the amount, its meaning and what it registers. */
export function workOf(
  start: Start,
  input: { value: Typed; payer: Payer; newId: (index: number) => string },
): Work {
  const books = booksOf(start, input.value);
  const typing = { ...start, ...input, ...books, ...amountOf(books, input.value) };
  const answered = { ...typing, ...answeringOf(typing) };
  const decided = {
    ...answered,
    ...standingOf(answered),
    agreeable: agreeableOf(answered),
  };
  return { ...decided, ...registeredOf(decided) };
}

/** Only looking at a charge must not make it look paid. */
export const isLooking = ({ value, first, usual, usesCredit }: Work): boolean =>
  !value.touched &&
  value.elsewhere === null &&
  value.on === first.on &&
  value.method === usual &&
  !value.fees &&
  value.fee === null &&
  value.interest === null &&
  value.picked === null &&
  !usesCredit;

/** How many of the next tuitions a credit of what came in beyond would reach. */
export const nextReachedBy = ({ base, charge, reading, value: { on } }: Work): number =>
  creditShares(base, { charge, cents: reading.extra, on }).shares.length;
