import { priceAfterDiscountCents } from "./monthly-contract.js";
import {
  accrueInterest,
  applyHistoricalFact,
  initialAccrual,
  onTimeWithoutCharges,
  orderedFacts,
  paidCents,
  recordedAdjustments,
  roundedInterest,
  type AccrualState,
  type SettlementFact,
  type SettlementInput,
  type SettlementPayment,
} from "./payment-settlement.js";

/** Every dated fact of one installment, before choosing the date it is looked at from. */
export type SettlementHistory = {
  nominalCents: number;
  terms: SettlementInput["terms"];
  payments: SettlementPayment[];
  refunds: SettlementPayment[];
  principalAdjustments: SettlementPayment[];
  chargeAdjustments: SettlementPayment[];
  /** Interest already on the books; only contractual interest counts as posted. */
  postedInterest: SettlementPayment[];
  suspensions: NonNullable<SettlementInput["suspensions"]>;
  /** Dates of receipts on which staff granted the punctuality discount outside its rule. */
  grantDates: string[];
};
type Correction = { date: string; amountCents: number };
/** With the source of the waiver it fits, to be weighed at the same moment. */
type WaiverCorrection = Correction & { sourceId?: string };
export type SettlementCorrections = {
  /** Interest posted by a date beyond what had accrued by then (negative) or short of it. */
  interest: Correction[];
  /** What waivers and replaced interest need to match what was really open on their date. */
  waivers: WaiverCorrection[];
  /** What is owed on the books once corrected; negative means money left over. */
  balanceCents: number;
};

/** The history as it was known on a date: whatever happened afterwards is left out. */
export function settlementKnownOn(history: SettlementHistory, date: string): SettlementInput {
  const known = <Fact extends { date: string }>(facts: Fact[]): Fact[] =>
    facts.filter((fact) => fact.date <= date);
  return {
    nominalCents: history.nominalCents,
    terms: history.terms,
    payments: known(history.payments),
    refunds: known(history.refunds),
    principalAdjustments: known(history.principalAdjustments),
    chargeAdjustments: known(history.chargeAdjustments),
    suspensions: known(history.suspensions),
    postedInterestCents: total(known(history.postedInterest)),
    effectiveDate: date,
  };
}

/**
 * What the books need after a payment dated before facts already recorded, or after a receipt was
 * cancelled. The other facts were worked out before that: an agreement may have posted interest that never accrued, or a receipt
 * waived less than what is open without the cancelled one. Replaying the dates in order finds both, so
 * the books end the same whatever order the payments were entered in.
 */
export function settlementCorrections(
  history: SettlementHistory,
  through: string,
): SettlementCorrections {
  const input = settlementKnownOn(history, through);
  const facts = orderedFacts(input);
  const posted = history.postedInterest.filter((row) => row.date <= through);
  const dates = new Set([...facts, ...posted].map((fact) => fact.date));
  const interest: Correction[] = [];
  const waivers: WaiverCorrection[] = [];
  const postingDates = datesWithPosting(input, posted);
  let state = initialAccrual(input);
  let postedCents = 0;
  for (const date of [...dates].toSorted()) {
    state = accrueUntil(state, { date, terms: input.terms });
    const accrued = roundedInterest(state.interest);
    const day = replayDay(state, {
      facts: facts.filter((fact) => fact.date === date),
      terms: input.terms,
      newInterestCents: Math.max(0, accrued - postedCents),
    });
    state = day.state;
    waivers.push(...day.waivers);
    postedCents += total(posted.filter((row) => row.date === date));
    if (!postingDates.has(date) || postedCents === accrued) continue;
    interest.push({ date, amountCents: accrued - postedCents });
    postedCents = accrued;
  }
  return {
    interest,
    waivers,
    balanceCents:
      input.nominalCents +
      recordedAdjustments(input) -
      paidCents(input) +
      total(interest) +
      total(waivers),
  };
}

/**
 * Receipts and negotiations post the interest accrued by their date. One that found none new left
 * no entry, but owes it when an earlier receipt is cancelled. History from before interest was
 * posted at all is left as it is.
 */
function datesWithPosting(input: SettlementInput, posted: SettlementPayment[]): Set<string> {
  const dates = posted.map((row) => row.date);
  if (dates.length === 0) return new Set();
  const received = input.payments.filter((row) => row.amountCents > 0);
  return new Set([...dates, ...[...received, ...(input.suspensions ?? [])].map((row) => row.date)]);
}

/**
 * The punctuality discount completed by receipts entered out of order: it belongs to the payment
 * date on which they settled the installment, whatever happened later. Only for an installment
 * without that discount yet.
 */
export function completedDiscount(
  history: SettlementHistory,
): (Correction & { granted: boolean }) | null {
  const { nominalCents, terms } = history;
  const amountCents = nominalCents - priceAfterDiscountCents(nominalCents, terms.discountPct);
  if (amountCents <= 0) return null;
  const received = history.payments.filter((row) => row.amountCents > 0);
  const dates = new Set(received.map((row) => row.date));
  for (const date of [...dates].toSorted()) {
    const onTime = onTimeWithoutCharges(settlementKnownOn(history, date));
    if (!onTime && !history.grantDates.includes(date)) continue;
    if (settlementCorrections(history, date).balanceCents <= amountCents)
      return { date, amountCents, granted: !onTime };
  }
  return null;
}

function total(rows: { amountCents: number }[]): number {
  return rows.reduce((sum, row) => sum + row.amountCents, 0);
}

function accrueUntil(
  state: AccrualState,
  { date, terms }: { date: string; terms: SettlementInput["terms"] },
): AccrualState {
  const accrued = accrueInterest({
    terms: { ...terms, dueDate: state.dueDate },
    from: state.date,
    through: date,
    principalCents: state.principal,
  });
  return { ...state, interest: state.interest + accrued, date };
}

/** Brings what is open to zero when all of it was waived, or when more than it was. */
function overWaivedCents(state: AccrualState, waivesAll: boolean): number {
  const open = roundedInterest(state.interest) + state.charges - state.paidInterest;
  return waivesAll || open < 0 ? -open : 0;
}

function replayDay(
  start: AccrualState,
  day: { facts: SettlementFact[]; terms: SettlementInput["terms"]; newInterestCents: number },
): { state: AccrualState; waivers: WaiverCorrection[] } {
  const waivers: WaiverCorrection[] = [];
  let state = start;
  let waivesAll = false;
  let { newInterestCents } = day;
  const correct = ({ date, sourceId }: SettlementPayment, amountCents: number): void => {
    if (amountCents === 0) return;
    state = { ...state, charges: state.charges + amountCents };
    waivers.push({ date, amountCents, ...(sourceId ? { sourceId } : {}) });
  };
  for (const [index, fact] of day.facts.entries()) {
    state = applyHistoricalFact({ state, fact, terms: day.terms });
    // A receipt takes over the interest accrued by then; another one that day finds none new.
    if (fact.kind === "payment" && fact.amountCents > 0) newInterestCents = 0;
    if (fact.kind !== "charge") continue;
    if (fact.waives === "newInterest") correct(fact, -fact.amountCents - newInterestCents);
    waivesAll ||= fact.waives === "everything";
    // Fees and waivers of one day are weighed together, whatever order they were recorded in.
    if (day.facts[index + 1]?.kind === "charge") continue;
    correct(fact, overWaivedCents(state, waivesAll));
    waivesAll = false;
  }
  return { state, waivers };
}
