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
export type SettlementCorrections = {
  /** Negative: interest posted on a date beyond what had accrued by then. */
  interest: Correction[];
  /** What waivers and replaced interest need to match what was really open on their date. */
  waivers: Correction[];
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
 * What the books need after a payment dated before facts already recorded. Those facts were worked
 * out without the payment: an agreement may have posted interest that never accrued, or a receipt
 * waived charges that the payment had already covered. Replaying the dates in order finds both, so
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
  const waivers: Correction[] = [];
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
    const postedToday = total(posted.filter((row) => row.date === date));
    const excess = postedToday > 0 ? Math.max(0, postedCents + postedToday - accrued) : 0;
    if (excess > 0) interest.push({ date, amountCents: -excess });
    postedCents += postedToday - excess;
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

function replayDay(
  start: AccrualState,
  day: { facts: SettlementFact[]; terms: SettlementInput["terms"]; newInterestCents: number },
): { state: AccrualState; waivers: Correction[] } {
  const waivers: Correction[] = [];
  let state = start;
  let waivesAll = false;
  const correct = (date: string, amountCents: number): void => {
    if (amountCents === 0) return;
    state = { ...state, charges: state.charges + amountCents };
    waivers.push({ date, amountCents });
  };
  for (const [index, fact] of day.facts.entries()) {
    state = applyHistoricalFact({ state, fact, terms: day.terms });
    if (fact.kind !== "charge") continue;
    if (fact.waives === "newInterest")
      correct(fact.date, Math.max(0, -fact.amountCents - day.newInterestCents));
    waivesAll ||= fact.waives === "everything";
    // Fees and waivers of one day are weighed together, whatever order they were recorded in.
    if (day.facts[index + 1]?.kind === "charge") continue;
    const open = roundedInterest(state.interest) + state.charges - state.paidInterest;
    if (waivesAll || open < 0) correct(fact.date, -open);
    waivesAll = false;
  }
  return { state, waivers };
}
