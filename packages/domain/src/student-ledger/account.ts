import { priceAfterDiscountCents } from "../monthly-contract.js";
import type { SettlementPayment } from "../payment-settlement.js";
import type { SettlementHistory } from "../settlement-corrections.js";
import { termOf, termsAt } from "./terms.js";
import {
  NOTHING_SETTLED,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerTerms,
  type TermName,
} from "./types.js";

/** One charge with everything that happened to it, as the settlement calculator reads it. */
export type Account = {
  charge: Charge;
  enrollment: LedgerEnrollment | undefined;
  history: SettlementHistory;
};
type Source = Pick<Account, "charge" | "enrollment"> & { timeline: SettlementHistory | undefined };

const PERCENT = 100;
const PCT_PRECISION = 10_000;
const CREDIT = "credit:";
export const creditSource = (chargeId: string): string => `${CREDIT}${chargeId}`;

/** A term typed in money as the percentage it is stored and charged by. */
export function percentOf(cents: number | null, baseCents: number): number | null {
  if (cents === null || cents === 0) return cents;
  if (baseCents <= 0) return 0;
  return Math.round((cents / baseCents) * PERCENT * PCT_PRECISION) / PCT_PRECISION;
}

export function sumOf(rows: readonly SettlementPayment[]): number {
  return rows.reduce((total, { amountCents }) => total + amountCents, 0);
}
/** Everything on the books, whatever the day; negative when more came in than was due. */
export function balanceOf({ history }: Account): number {
  const { nominalCents, payments, refunds, principalAdjustments } = history;
  const charges = sumOf(history.chargeAdjustments) + sumOf(history.postedInterest);
  return nominalCents + sumOf(principalAdjustments) + charges - sumOf(payments) + sumOf(refunds);
}

const NOT_READ_YET = Date.parse("9999-01-01");
/** What the server has not read yet comes after everything it has. */
export function nextRecordedAt(history: SettlementHistory): string {
  const { payments, refunds, principalAdjustments, chargeAdjustments, postedInterest } = history;
  const count = [payments, refunds, principalAdjustments, chargeAdjustments, postedInterest]
    .map((rows) => rows.length)
    .reduce((sum, length) => sum + length, history.suspensions.length);
  return new Date(NOT_READ_YET + count).toISOString();
}

function netOf(charge: Charge, enrollment: LedgerEnrollment | undefined): number {
  return Math.max(0, charge.cents - (termOf({ charge, enrollment }, "discount") ?? 0));
}

/** The facts a charge tells by itself, for one that no timeline was read for. */
function toldBy({ charge, enrollment }: Source): SettlementHistory {
  const { receipts, extended } = charge;
  const settled = charge.settled ?? NOTHING_SETTLED;
  const last = receipts.at(-1);
  const { on: date, id: sourceId } = last ?? { on: charge.due, id: "" };
  const fact = (amountCents: number): SettlementPayment[] =>
    last && amountCents !== 0 ? [{ date, sourceId, amountCents }] : [];
  const interest = settled.interest + settled.pending;
  // What was settled already counts the interest of the time given.
  const given = last ? Math.min(interest, extended?.owed ?? 0) : 0;
  return {
    nominalCents: netOf(charge, enrollment),
    terms: { dueDate: charge.due, monthlyPct: 0, discountPct: 0 },
    payments: receipts.map((row) => ({
      date: row.on,
      sourceId: row.id,
      amountCents: row.cents - (row === last ? settled.excess : 0),
    })),
    refunds: [],
    principalAdjustments: [
      ...fact(-settled.punctual).map((row) => ({ ...row, mark: "punctuality" as const })),
      ...fact(-settled.forgiven).map((row) => ({ ...row, mark: "forgiven" as const })),
    ],
    chargeAdjustments: fact(settled.lateFee).map((row) => ({
      ...row,
      mark: "lateFee" as const,
    })),
    postedInterest: [
      ...fact(interest - given),
      ...(extended && given > 0
        ? [{ date: extended.on, amountCents: given, sourceId: `term:${extended.on}` }]
        : []),
    ],
    suspensions: extended && last ? [{ date: extended.on, newDueDate: charge.due }] : [],
    grantDates: [],
  };
}

/** By what paid them, the entries added up over what was there. */
function addedUp(
  rows: readonly Pick<SettlementPayment, "sourceId" | "amountCents">[],
  known: ReadonlyMap<string, number> = new Map(),
): Map<string, number> {
  const total = new Map(known);
  for (const { sourceId, amountCents } of rows)
    if (sourceId) total.set(sourceId, (total.get(sourceId) ?? 0) + amountCents);
  return total;
}

/** Leaves out what came with a receipt or a credit that the charge no longer has. */
function withoutGone(
  history: SettlementHistory,
  { charge, receiptIds }: { charge: Charge; receiptIds: ReadonlySet<string> },
): SettlementHistory {
  const credits = addedUp(
    charge.credits.map(({ from, cents }) => ({ sourceId: creditSource(from), amountCents: cents })),
  );
  const paid = addedUp(history.payments);
  const held = addedUp(
    history.refunds.map((row) => ({ ...row, amountCents: -row.amountCents })),
    paid,
  );
  const gone = new Set(
    [...paid.keys()].filter((id) =>
      id.startsWith(CREDIT)
        ? credits.get(id) !== held.get(id)
        : // What was all given back leaves the list of receipts, but it did happen.
          !receiptIds.has(id) && held.get(id) !== 0,
    ),
  );
  const missing = charge.credits.filter(({ from }) => {
    const id = creditSource(from);
    return gone.has(id) || !paid.has(id);
  });
  if (gone.size === 0 && missing.length === 0) return history;
  const keep = (rows: SettlementPayment[]): SettlementPayment[] =>
    rows.filter(({ sourceId }) => !sourceId || !gone.has(sourceId));
  return {
    ...history,
    payments: keep(history.payments),
    refunds: keep(history.refunds),
    principalAdjustments: keep(history.principalAdjustments),
    chargeAdjustments: keep(history.chargeAdjustments),
    postedInterest: keep(history.postedInterest),
    grantDates: receiptIds.size === 0 ? [] : history.grantDates,
  };
}

/** The credit counts from the day its money came in on the other charge. */
function withCredits(
  history: SettlementHistory,
  { charge, charges }: { charge: Charge; charges: readonly Charge[] },
): SettlementHistory {
  const known = new Set(history.payments.map(({ sourceId }) => sourceId));
  const fresh = charge.credits.filter(({ from }) => !known.has(creditSource(from)));
  if (fresh.length === 0) return history;
  const recordedAt = nextRecordedAt(history);
  return {
    ...history,
    payments: [
      ...history.payments,
      ...fresh.map(({ from, cents }) => ({
        date: charges.find(({ id }) => id === from)?.receipts.at(-1)?.on ?? charge.due,
        amountCents: cents,
        sourceId: creditSource(from),
        recordedAt,
      })),
    ],
  };
}

/** Told apart from what came with money: those entries have the identity of what paid them. */
export function isTermEntry(history: SettlementHistory): (row: SettlementPayment) => boolean {
  const paying = new Set(history.payments.map(({ sourceId }) => sourceId));
  return ({ sourceId }) =>
    sourceId !== undefined && !paying.has(sourceId) && !sourceId.startsWith(CREDIT);
}

type Extending = Pick<Charge, "due" | "extended"> & { receiptIds: ReadonlySet<string> };
/** What was written by the agreements about time, apart from what came with a receipt. */
function agreedEntries(
  history: SettlementHistory,
  receiptIds: ReadonlySet<string>,
): { interest: SettlementPayment[]; charges: SettlementPayment[] } {
  const isAgreed = isTermEntry(history);
  const fromTerm = (rows: SettlementPayment[]): SettlementPayment[] =>
    rows.filter((row) => !receiptIds.has(row.sourceId ?? "") && isAgreed(row));
  return {
    interest: fromTerm(history.postedInterest),
    charges: fromTerm(history.chargeAdjustments),
  };
}

/** No time given is in force: the date is the one on the charge, and nothing of them is left. */
function withoutExtension(
  history: SettlementHistory,
  { due, receiptIds }: Pick<Extending, "due" | "receiptIds">,
): SettlementHistory {
  const { interest, charges } = agreedEntries(history, receiptIds);
  const taken = new Set([...interest, ...charges]);
  return {
    ...history,
    terms: { ...history.terms, dueDate: due },
    postedInterest: history.postedInterest.filter((row) => !taken.has(row)),
    chargeAdjustments: history.chargeAdjustments.filter((row) => !taken.has(row)),
    suspensions: [],
  };
}

/** The time given is already in the timeline; only its new date can be another. */
function withNewDue(
  history: SettlementHistory,
  { due, on }: { due: string; on: string },
): SettlementHistory {
  const { suspensions } = history;
  const last = suspensions.at(-1);
  if (!last && history.terms.dueDate !== due)
    return { ...history, suspensions: [{ date: on, newDueDate: due }] };
  if (!last || last.newDueDate === due) return history;
  return { ...history, suspensions: [...suspensions.slice(0, -1), { ...last, newDueDate: due }] };
}

/** More time given or taken back since the timeline was read. */
function withExtension(
  history: SettlementHistory,
  { due, extended, receiptIds }: Extending,
): SettlementHistory {
  if (!extended) return withoutExtension(history, { due, receiptIds });
  const { suspensions } = history;
  const { on, owed } = extended;
  const { interest, charges } = agreedEntries(history, receiptIds);
  if (suspensions.some(({ date }) => date > on)) {
    // The newest time given was taken back, and an older one is in force again.
    const later = new Set(interest.filter(({ date }) => date > on));
    return withExtension(
      {
        ...history,
        postedInterest: history.postedInterest.filter((row) => !later.has(row)),
        suspensions: suspensions.filter(({ date }) => date <= on),
      },
      { due, extended, receiptIds },
    );
  }
  if ([...suspensions, ...interest, ...charges].some(({ date }) => date === on))
    return withNewDue(history, { due, on });
  const isTerm = ({ sourceId }: SettlementPayment): boolean =>
    !sourceId || (!receiptIds.has(sourceId) && !sourceId.startsWith(CREDIT));
  const recorded = [...history.postedInterest, ...history.chargeAdjustments].filter((row) =>
    isTerm(row),
  );
  const amountCents = owed - Math.max(0, sumOf(recorded));
  const recordedAt = nextRecordedAt(history);
  return {
    ...history,
    postedInterest:
      amountCents > 0
        ? [...history.postedInterest, { date: on, amountCents, sourceId: `term:${on}`, recordedAt }]
        : history.postedInterest,
    suspensions: [...suspensions, { date: on, newDueDate: due, recordedAt }],
  };
}

/** The exact rate while the money still says the same; what was typed in money rules otherwise. */
function rateFor(
  cents: number | null,
  input: {
    known: number;
    /** The amount now first; the terms may have been written over what it was at the start. */
    bases: readonly [number, ...number[]];
    inMoney: (base: number, pct: number) => number;
  },
): number {
  const { known, bases, inMoney } = input;
  if (bases.some((base) => inMoney(base, known) === (cents ?? 0))) return known;
  return percentOf(cents, bases[0]) ?? 0;
}

/** Written on the charge by itself, with no receipt or negotiation behind it. */
const isLoose = ({ sourceId, mark }: SettlementPayment): boolean => !sourceId && !mark;
/** Once the discount is less than the loose entries add up to, one fixed discount replaces them. */
function withoutReplaced(history: SettlementHistory, discount: number): SettlementHistory {
  const loose = history.principalAdjustments.filter((row) => isLoose(row));
  if (loose.some(({ amountCents }) => amountCents > 0) || discount >= -sumOf(loose)) return history;
  return {
    ...history,
    principalAdjustments: history.principalAdjustments.filter((row) => !isLoose(row)),
  };
}

/** The amount and the terms as they are on the charge now, over the facts already recorded. */
function withTermsNow({ charge, enrollment }: Source, read: SettlementHistory): SettlementHistory {
  // Terms that follow an enrollment nobody gave here are the ones recorded.
  if (charge.kind === "TUITION" && charge.enrollmentId && !enrollment) return read;
  const { settled } = charge;
  const term = (name: TermName): number | null => termOf({ charge, enrollment }, name);
  const history = withoutReplaced(read, term("discount") ?? 0);
  const base = netOf(charge, enrollment);
  const recorded = history.nominalCents + sumOf(history.principalAdjustments);
  const change = base - recorded - (settled?.punctual ?? 0) - (settled?.forgiven ?? 0);
  const { monthlyPct, discountPct } = history.terms;
  const bases =
    change === 0 ? ([base, history.nominalCents, charge.cents] as const) : ([base] as const);
  // The discount for paying on time is over the agreed amount, which loose entries never lower.
  const nominalCents = history.nominalCents + change;
  return {
    ...history,
    nominalCents,
    terms: {
      ...history.terms,
      monthlyPct: rateFor(term("interest"), {
        known: monthlyPct,
        bases,
        inMoney: (cents, pct) => Math.round((cents * pct) / PERCENT),
      }),
      discountPct: rateFor(term("punctuality"), {
        known: discountPct,
        bases: [nominalCents, ...bases],
        inMoney: (cents, pct) => cents - priceAfterDiscountCents(cents, pct),
      }),
    },
  };
}

function historyNow(source: Source, charges: readonly Charge[]): SettlementHistory {
  const { charge, timeline } = source;
  const receiptIds = new Set(charge.receipts.map(({ id }) => id));
  const read = timeline ? withoutGone(timeline, { charge, receiptIds }) : toldBy(source);
  const received = withCredits(read, { charge, charges });
  return withTermsNow(
    source,
    withExtension(received, { due: charge.due, extended: charge.extended, receiptIds }),
  );
}

/** The terms that are the agreed ones once the discount is the agreed one too. */
function onlyFromDiscount(
  { charge, history }: Account,
  { enrollment, terms }: { enrollment: LedgerEnrollment; terms: LedgerTerms },
): ("interest" | "punctuality")[] {
  if (charge.cents !== enrollment.monthly) return [];
  const base = charge.cents - (terms.discount ?? 0);
  const { monthlyPct, discountPct } = history.terms;
  const interest = Math.round((base * monthlyPct) / PERCENT);
  const punctuality = base - priceAfterDiscountCents(base, discountPct);
  return [
    ...(interest === (terms.interest ?? 0) ? (["interest"] as const) : []),
    ...(punctuality === (terms.punctuality ?? 0) ? (["punctuality"] as const) : []),
  ];
}

/**
 * The terms of the charge itself after one of them is typed. A discount changes what the agreed
 * percentages are worth, so while it is the agreed one, what only came from it follows again. A
 * field cleared to type another amount passes through there, so moving on brings them back.
 */
export function withOwnTerm(
  account: Account,
  { own: typed, name, cents }: { own: Charge["own"]; name: TermName; cents: number | null },
): Charge["own"] {
  const { charge, enrollment } = account;
  const rest = Object.entries(typed).filter(([key]) => key !== name);
  const own: Charge["own"] = Object.fromEntries(cents === null ? rest : [...rest, [name, cents]]);
  if (name !== "discount" || charge.kind !== "TUITION" || !enrollment) return own;
  const terms = termsAt(enrollment, charge.due);
  const isAgreed = ({ discount = terms.discount }: Charge["own"]): boolean =>
    (discount ?? 0) === (terms.discount ?? 0);
  const following = onlyFromDiscount(account, { enrollment, terms });
  const saved = Object.entries(charge.own).filter(([key]) =>
    following.some((term) => term === key),
  );
  if (isAgreed(own))
    return Object.fromEntries(
      Object.entries(own).filter(
        ([key, value]) => !saved.some(([term, was]) => term === key && was === value),
      ),
    );
  return isAgreed(typed) ? { ...Object.fromEntries(saved), ...own } : own;
}

type Kept = Source & { account: Account };
const kept = new WeakMap<Charge, Kept>();
/**
 * The charge ready to be quoted: what the server read, with whatever the open panel changed. The
 * same objects give the same account, so a list only works out the rows that changed.
 */
export function accountOf(ledger: LedgerFacts, charge: Charge): Account {
  const enrollment = ledger.enrollments.find(({ id }) => id === charge.enrollmentId);
  const timeline = ledger.timelines?.[charge.id];
  const found = kept.get(charge);
  if (found && found.enrollment === enrollment && found.timeline === timeline) return found.account;
  const source = { charge, enrollment, timeline };
  const account = { charge, enrollment, history: historyNow(source, ledger.charges) };
  kept.set(charge, { ...source, account });
  return account;
}
