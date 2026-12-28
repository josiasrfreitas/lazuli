import { priceAfterDiscountCents } from "../monthly-contract.js";
import type { SettlementPayment } from "../payment-settlement.js";
import type { SettlementHistory } from "../settlement-corrections.js";
import { termOf } from "./terms.js";
import type { Charge, LedgerEnrollment, LedgerFacts, TermName } from "./types.js";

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
  const { settled, receipts, extended } = charge;
  const last = receipts.at(-1);
  const at = { date: last?.on ?? charge.due, sourceId: last?.id ?? "" };
  const fact = (amountCents: number): SettlementPayment[] =>
    last && amountCents !== 0 ? [{ ...at, amountCents }] : [];
  const interest = (settled?.interest ?? 0) + (settled?.pending ?? 0);
  // What was settled already counts the interest of the time given.
  const given = last ? Math.min(interest, extended?.owed ?? 0) : 0;
  return {
    nominalCents: netOf(charge, enrollment),
    terms: { dueDate: charge.due, monthlyPct: 0, discountPct: 0 },
    payments: receipts.map((row) => ({
      date: row.on,
      sourceId: row.id,
      amountCents: row.cents - (row === last ? (settled?.excess ?? 0) : 0),
    })),
    refunds: [],
    principalAdjustments: [
      ...fact(-(settled?.punctual ?? 0)).map((row) => ({ ...row, mark: "punctuality" as const })),
      ...fact(-(settled?.forgiven ?? 0)).map((row) => ({ ...row, mark: "forgiven" as const })),
    ],
    chargeAdjustments: fact(settled?.lateFee ?? 0).map((row) => ({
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

/** Leaves out what came with a receipt or a credit that the charge no longer has. */
function withoutGone(
  history: SettlementHistory,
  { charge, receiptIds }: { charge: Charge; receiptIds: ReadonlySet<string> },
): SettlementHistory {
  const credits = new Map<string, number>();
  for (const { from, cents } of charge.credits)
    credits.set(creditSource(from), (credits.get(creditSource(from)) ?? 0) + cents);
  const paid = new Map<string, number>();
  for (const { sourceId, amountCents } of history.payments)
    if (sourceId) paid.set(sourceId, (paid.get(sourceId) ?? 0) + amountCents);
  const held = new Map(paid);
  for (const { sourceId, amountCents } of history.refunds)
    if (sourceId) held.set(sourceId, (held.get(sourceId) ?? 0) - amountCents);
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

/** More time given or taken back since the timeline was read. */
function withExtension(
  { due, extended }: Pick<Charge, "due" | "extended">,
  history: SettlementHistory,
  receiptIds: ReadonlySet<string>,
): SettlementHistory {
  const { suspensions } = history;
  const isTerm = ({ sourceId }: SettlementPayment): boolean =>
    !sourceId || (!receiptIds.has(sourceId) && !sourceId.startsWith(CREDIT));
  const isAgreed = isTermEntry(history);
  const fromTerm = (rows: SettlementPayment[]): SettlementPayment[] =>
    rows.filter((row) => !receiptIds.has(row.sourceId ?? "") && isAgreed(row));
  if (!extended) {
    const taken = new Set([
      ...fromTerm(history.postedInterest),
      ...fromTerm(history.chargeAdjustments),
    ]);
    return {
      ...history,
      terms: { ...history.terms, dueDate: due },
      postedInterest: history.postedInterest.filter((row) => !taken.has(row)),
      chargeAdjustments: history.chargeAdjustments.filter((row) => !taken.has(row)),
      suspensions: [],
    };
  }
  const { on, owed } = extended;
  if (suspensions.some(({ date }) => date > on)) {
    // The newest time given was taken back, and an older one is in force again.
    const later = new Set(fromTerm(history.postedInterest).filter(({ date }) => date > on));
    return withExtension(
      { due, extended },
      {
        ...history,
        postedInterest: history.postedInterest.filter((row) => !later.has(row)),
        suspensions: suspensions.filter(({ date }) => date <= on),
      },
      receiptIds,
    );
  }
  const last = suspensions.at(-1);
  const known =
    suspensions.some(({ date }) => date === on) ||
    [...fromTerm(history.postedInterest), ...fromTerm(history.chargeAdjustments)].some(
      ({ date }) => date === on,
    );
  if (known) {
    if (!last && history.terms.dueDate !== due)
      return { ...history, suspensions: [{ date: on, newDueDate: due }] };
    if (!last || last.newDueDate === due) return history;
    return { ...history, suspensions: [...suspensions.slice(0, -1), { ...last, newDueDate: due }] };
  }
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

/** The amount and the terms as they are on the charge now, over the facts already recorded. */
function withTermsNow(
  { charge, enrollment }: Source,
  history: SettlementHistory,
): SettlementHistory {
  // Terms that follow an enrollment nobody gave here are the ones recorded.
  if (charge.kind === "TUITION" && charge.enrollmentId && !enrollment) return history;
  const { settled } = charge;
  const base = netOf(charge, enrollment);
  const recorded = history.nominalCents + sumOf(history.principalAdjustments);
  const change = base - recorded - (settled?.punctual ?? 0) - (settled?.forgiven ?? 0);
  const term = (name: TermName): number | null => termOf({ charge, enrollment }, name);
  const { monthlyPct, discountPct } = history.terms;
  const bases =
    change === 0 ? ([base, history.nominalCents, charge.cents] as const) : ([base] as const);
  return {
    ...history,
    nominalCents: history.nominalCents + change,
    terms: {
      ...history.terms,
      monthlyPct: rateFor(term("interest"), {
        known: monthlyPct,
        bases,
        inMoney: (cents, pct) => Math.round((cents * pct) / PERCENT),
      }),
      discountPct: rateFor(term("punctuality"), {
        known: discountPct,
        bases,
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
  return withTermsNow(source, withExtension(charge, received, receiptIds));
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
