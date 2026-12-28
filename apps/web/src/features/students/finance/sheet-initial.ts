import {
  NO_TERMS,
  addMonths,
  byDate,
  currentTerms,
  monthsBetween,
  type Charge,
  type LedgerEnrollment,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import { averageInstallment } from "@lazuli/domain";
import type { StudentLedger } from "@lazuli/validators";
import {
  MAX_COUNT,
  NOT_ASKED,
  WHOLE,
  YEAR,
  blank,
  replan,
  tuitionIn,
  type SheetState,
} from "./sheet-state";
import type { SheetTarget } from "./store";

const USUAL_DAY = 10;
type Contracts = StudentLedger["details"]["contracts"];

/** The sheet as it opens, before anything is typed in it. */
export function initialSheet(
  ledger: LedgerFacts & { details?: { contracts: Contracts } },
  { target, today }: { target: SheetTarget; today: string },
): SheetState {
  const { mode, enrollmentId, combine } = target;
  const source = ledger.enrollments.find(({ id }) => id === enrollmentId);
  const mine = byDate(ledger.charges.filter((row) => source && row.enrollmentId === source.id));
  if (mode === "fix" && source) return recorded(source, { mine, today });
  if (combine && source) return firstContract(source, today);
  if (mode !== "renew" || !source) return started(fromNothing(today), today);
  const agreement = ledger.details?.contracts[source.id];
  return started(fromBefore(source, { tuition: tuitionIn(mine), agreement }), today);
}

/** The enrollment on record, with every charge it has. */
function recorded(
  source: LedgerEnrollment,
  { mine, today }: { mine: Charge[]; today: string },
): SheetState {
  const tuition = tuitionIn(mine);
  const [first, last] = [tuition[0]?.due ?? source.start, tuition.at(-1)?.due ?? source.end];
  return {
    id: source.id,
    contractId: source.contractId ?? crypto.randomUUID(),
    today,
    classes: source.classes,
    agreed: source.agreed,
    monthly: source.monthly,
    start: tuition.length > 0 && source.start === first ? "" : source.start,
    end: tuition.length > 0 && source.end === last ? "" : source.end,
    first,
    terms: currentTerms(source),
    rows: mine,
    loose: [],
    previous: "keep",
    risk: source.risk,
    ...NOT_ASKED,
    byTotal: source.byTotal === true,
  };
}

/** What a new enrollment starts from. */
type Beginning = Pick<SheetState, "first" | "monthly" | "byTotal" | "terms" | "scholarship"> & {
  count: number;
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
function sameTotal(tuition: Charge[]): Pick<Beginning, "monthly" | "byTotal" | "amounts"> {
  const amounts = tuition.map(({ cents }) => cents);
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
      ? sameTotal(tuition)
      : { monthly: renewed.monthly, byTotal: false }),
    terms: currentTerms(renewed),
    scholarship: pct ? { pct, agreement: agreement.scholarshipAgreement ?? "" } : null,
    count: pct === WHOLE ? 0 : installmentsOf(renewed, tuition.length),
  };
}
function started({ count, amounts, ...beginning }: Beginning, today: string): SheetState {
  const id = crypto.randomUUID();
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
    loose: [],
    previous: "keep",
    risk: false,
    ...NOT_ASKED,
    ...beginning,
  };
}

/** The enrollment as it is, with one installment for each of its months. */
function firstContract(source: LedgerEnrollment, today: string): SheetState {
  const { id, start, end } = source;
  // Without an end yet, how many there are is for the person to say.
  const open = end <= start;
  const state: SheetState = {
    id,
    contractId: crypto.randomUUID(),
    today,
    classes: source.classes,
    agreed: true,
    monthly: null,
    start,
    end: open ? "" : end,
    first: start,
    terms: NO_TERMS,
    rows: [],
    loose: [],
    previous: "keep",
    risk: source.risk,
    ...NOT_ASKED,
    known: true,
  };
  if (open) return state;
  return replan(state, { first: start, count: installmentsOf(source, 0), fixing: false });
}

/** As many as before; without any before, one for each month of the period. */
function installmentsOf(renewed: LedgerEnrollment, before: number): number {
  if (before > 0) return before;
  const months = monthsBetween(renewed.start, renewed.end) + 1;
  return Math.min(MAX_COUNT, Math.max(1, months));
}
