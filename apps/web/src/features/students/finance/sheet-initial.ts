import {
  NO_TERMS,
  addMonths,
  currentTerms,
  dayOf,
  monthsBetween,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { averageInstallment } from "@lazuli/domain";
import { afterLast } from "@lazuli/domain/registration-dates";
import type { StudentLedger } from "@lazuli/validators";
import {
  MAX_COUNT,
  NOT_ASKED,
  WHOLE,
  YEAR,
  blank,
  tuitionIn,
  type SheetState,
} from "./sheet-state";
import type { SheetTarget } from "./store";

const USUAL_DAY = 10;
type Contracts = StudentLedger["details"]["contracts"];
type Opening = LedgerFacts & { details?: { contracts: Contracts } };

/** The contract that a period still without one goes on from: the last there was before it. */
export const agreedBefore = (
  { enrollments }: Pick<LedgerFacts, "enrollments">,
  waiting: LedgerEnrollment,
): LedgerEnrollment | undefined =>
  enrollments
    .filter(({ agreed, start }) => agreed && start < waiting.start)
    .toSorted((one, other) => other.start.localeCompare(one.start))[0];

const tuitionOf = ({ charges }: Opening, { id }: LedgerEnrollment): Charge[] =>
  tuitionIn(charges.filter(({ enrollmentId }) => enrollmentId === id));
const goingFrom = (ledger: Opening, row: LedgerEnrollment): Beginning =>
  fromBefore(row, {
    tuition: tuitionOf(ledger, row),
    agreement: ledger.details?.contracts[row.id],
  });
/** The sheet as it opens, before anything is typed in it. */
export function initialSheet(
  ledger: Opening,
  { target, today }: { target: SheetTarget; today: string },
): SheetState {
  const { mode, enrollmentId, combine } = target;
  const source = ledger.enrollments.find(({ id }) => id === enrollmentId);
  if (combine && source) return firstContract(ledger, { source, today });
  const opensOn = afterLast(ledger.enrollments);
  if (mode === "renew" && source && opensOn)
    return started(openingOn(goingFrom(ledger, source), opensOn), { today });
  const blankOne = fromNothing(today);
  // Long after the last one, only the installments say when it begins.
  return started(opensOn && opensOn > today ? openingOn(blankOne, opensOn) : blankOne, { today });
}

/** A new one begins the day after the last, and no installment of it comes before. */
function openingOn(beginning: Beginning, opensOn: string): Beginning {
  const day = dayOf(beginning.first);
  const opening = addMonths(opensOn, { months: 0, day });
  const next = opening < opensOn ? addMonths(opensOn, { months: 1, day }) : opening;
  return { ...beginning, opensOn, first: beginning.first < opensOn ? next : beginning.first };
}

/** What a new enrollment starts from. */
type Beginning = Pick<SheetState, "first" | "monthly" | "byTotal" | "terms" | "scholarship"> & {
  count: number;
  opensOn?: string;
  /** By total, the amount of each installment. */
  amounts?: number[];
};
const fromNothing = (today: string): Beginning => ({
  first: addMonths(today, { months: 1, day: USUAL_DAY }),
  monthly: null,
  byTotal: false,
  terms: NO_TERMS,
  scholarship: null,
  count: YEAR,
});
/** The total goes on too: the same installments, one after the other. */
function sameTotal(amounts: number[]): Pick<Beginning, "monthly" | "byTotal" | "amounts"> {
  const total = amounts.reduce((sum, cents) => sum + cents, 0);
  return { monthly: averageInstallment(total, amounts.length), byTotal: true, amounts };
}
function fromBefore(
  renewed: LedgerEnrollment,
  { tuition, agreement }: { tuition: Charge[]; agreement: Contracts[string] | undefined },
): Beginning {
  const pct = agreement?.scholarshipPct;
  return {
    first: addMonths(tuition.at(-1)?.due ?? renewed.end, 1),
    ...(renewed.byTotal && pct !== WHOLE && tuition.length > 0
      ? sameTotal(tuition.map(({ cents }) => cents))
      : { monthly: renewed.monthly, byTotal: false }),
    terms: currentTerms(renewed),
    scholarship: pct ? { pct, agreement: agreement.scholarshipAgreement ?? "" } : null,
    count: pct === WHOLE ? 0 : installmentsOf(renewed, tuition.length),
  };
}
function started(
  { count, amounts, ...beginning }: Beginning,
  { today, id = crypto.randomUUID() }: { today: string; id?: string },
): SheetState {
  const { first, monthly } = beginning;
  return {
    id,
    contractId: crypto.randomUUID(),
    today,
    classes: [],
    agreed: true,
    start: "",
    end: "",
    // The book is an option of the new enrollment: it never comes in by itself.
    rows: Array.from({ length: count }, (_item, index) =>
      blank({
        enrollmentId: id,
        kind: "TUITION",
        due: addMonths(first, index),
        cents: amounts?.[index] ?? monthly ?? 0,
        today,
      }),
    ),
    previous: "keep",
    risk: false,
    ...NOT_ASKED,
    ...beginning,
  };
}

/**
 * The first month of this period not charged yet, on the day of the month that was agreed. It may
 * be after the end, when the contract before already charged for all of it.
 */
function firstWithin(
  { start, end }: LedgerEnrollment,
  { next, charged }: { next: string; charged: string | undefined },
): string {
  const opening = addMonths(start, { months: 0, day: dayOf(next) });
  if (next <= opening) return opening;
  return charged || next <= end ? next : start;
}
type Before = { before: Beginning | undefined; charged: string | undefined };
function monthsLeft(
  source: LedgerEnrollment,
  { before, charged }: Before,
): Pick<SheetState, "first" | "chargedUntil"> & { months: number } {
  const { start, end } = source;
  // Without an end yet, how many there are is for the person to say.
  if (end <= start) return { first: start, months: 0, chargedUntil: "" };
  const first = before ? firstWithin(source, { next: before.first, charged }) : start;
  const months = Math.min(MAX_COUNT, Math.max(0, monthsBetween(first, end) + 1));
  return { first, months, chargedUntil: months === 0 && charged ? charged : "" };
}
/** A total goes on with its own installments, and a full scholarship without any. */
function overMonths(beginning: Beginning, months: number): Beginning {
  if (beginning.count === 0) return beginning;
  const amounts = beginning.amounts?.slice(0, months) ?? [];
  if (amounts.length === 0) return { ...beginning, count: months };
  return { ...beginning, ...sameTotal(amounts), count: amounts.length };
}
/**
 * The enrollment as it is, with one installment for each of its months that nobody charged yet, on
 * the conditions of the contract before it.
 */
function firstContract(
  ledger: Opening,
  { source, today }: { source: LedgerEnrollment; today: string },
): SheetState {
  const { id, start, end, classes, risk } = source;
  const last = agreedBefore(ledger, source);
  const before = last && goingFrom(ledger, last);
  const charged = last && tuitionOf(ledger, last).at(-1)?.due;
  const { first, months, chargedUntil } = monthsLeft(source, { before, charged });
  const beginning = overMonths(before ?? fromNothing(today), months);
  return {
    ...started({ ...beginning, first }, { today, id }),
    classes,
    start,
    end: end <= start ? "" : end,
    risk,
    known: true,
    chargedUntil,
  };
}

/** As many as before; without any before, one for each month of the period. */
function installmentsOf(renewed: LedgerEnrollment, before: number): number {
  if (before > 0) return before;
  const months = monthsBetween(renewed.start, renewed.end) + 1;
  return Math.min(MAX_COUNT, Math.max(1, months));
}
