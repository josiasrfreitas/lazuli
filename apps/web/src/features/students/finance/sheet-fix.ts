import { priceAfterDiscountCents } from "@lazuli/domain";
import {
  NO_TERMS,
  TERM_NAMES,
  addMonths,
  byDate,
  currentTerms,
  dayOf,
  termOf,
  type Charge,
  type LedgerEnrollment,
  type LedgerTerms,
} from "@lazuli/domain/student-ledger";
import type { RecordedTerms } from "../profile/contract-terms-model";
import {
  isDateOnly,
  type ScheduleRow,
  type ScheduleSource,
} from "../profile/contract-schedule-model";
import { fullMonthly } from "./scholarship";
import {
  MAX_COUNT,
  NOT_ASKED,
  WHOLE,
  blank,
  reshape,
  tuitionIn,
  usualDay,
  withAmount,
  withTerms,
  type SheetState,
} from "./sheet-state";

/** The contract as the server has it, which the sheet starts from. */
export type ContractOnRecord = { source: ScheduleSource; terms: RecordedTerms };

/** What is known of the contract being corrected, beside what the sheet writes. */
export type Fix = {
  /** Another one means the contract changed, and a draft over the old one is worth nothing. */
  key: string;
  /** Paid, negotiated or waived: they are read, and nothing here changes them. */
  locked: string[];
  settled: string[];
  /** With an amount of their own in a contract by the month, which is not told by them. */
  apart: string[];
  /** The terms each installment had, which the ones already owed or settled keep. */
  had: Record<string, LedgerTerms>;
  end: string;
  lastDue: string;
  /** The amount before the scholarship. */
  whole: number | null;
  /** Off on time once there is no scholarship any more. */
  standardPct: number | null;
  /** It has where to write a new installment. */
  chargeable: boolean;
};

export const isLocked = ({ fix }: Pick<SheetState, "fix">, { id }: Pick<Charge, "id">): boolean =>
  fix?.locked.includes(id) ?? false;
const isOwed = ({ fix, today }: SheetState, { id, due }: Charge): boolean =>
  Boolean(fix && id in fix.had && due < today);
/** Another tuition or another total goes to what is still to come, never to what already came. */
export const isKept = (state: SheetState, row: Charge): boolean =>
  isLocked(state, row) || isOwed(state, row);

/** What each charge has agreed, as the contract will have it once this is saved. */
export function termsIn(state: SheetState, row: Charge): LedgerTerms {
  if (row.kind !== "TUITION") return NO_TERMS;
  const follows = { ...state.terms };
  for (const name of TERM_NAMES) {
    const own = row.own[name];
    if (own !== undefined) follows[name] = own;
  }
  const had = state.fix?.had[row.id];
  if (!had) return follows;
  if (state.fix?.settled.includes(row.id) || isOwed(state, row)) return had;
  return isLocked(state, row) ? { ...follows, discount: had.discount } : follows;
}

/** The end follows an installment that goes past it, and never comes back by itself. */
export const reachedEnd = ({ end, lastDue }: Fix, last: string | undefined): string =>
  last !== undefined && last > lastDue && last > end ? last : end;

const lastOf = (rows: readonly Charge[]): string => byDate(rows).at(-1)?.due ?? "";
export const openIn = (state: SheetState): Charge[] =>
  tuitionIn(state.rows).filter((row) => !isLocked(state, row));
/** What a change of the whole contract reaches: an overdue one only changes by itself. */
const comingIn = (state: SheetState): Charge[] =>
  tuitionIn(state.rows).filter((row) => !isKept(state, row));
/** The first one still to come. */
export const firstOpen = (state: SheetState): string => comingIn(state)[0]?.due ?? "";

function keyOf({ source, terms }: ContractOnRecord): string {
  const { rows, endsOn } = source;
  // Charges grow by the day; they are no change of the contract.
  return JSON.stringify([terms, endsOn, rows.map(({ chargesCents: _charges, ...row }) => row)]);
}
function agreedTermsOf(charge: Charge, enrollment: LedgerEnrollment): LedgerTerms {
  const terms = { ...NO_TERMS };
  for (const name of TERM_NAMES) terms[name] = termOf({ charge, enrollment }, name);
  return terms;
}
function facts(known: ScheduleRow | undefined): Record<"locked" | "settled", boolean> {
  if (!known) return { locked: true, settled: true };
  const settled = known.waived || known.openPrincipalCents === 0;
  return { settled, locked: isDateOnly(known) || known.kept !== null };
}

/** The contract on record, ready to be corrected in the same sheet that creates one. */
export function contractSheet(
  source: LedgerEnrollment,
  { mine, today, contract }: { mine: Charge[]; today: string; contract: ContractOnRecord },
): SheetState {
  const { terms } = contract;
  const tuition = tuitionIn(mine);
  const known = new Map(contract.source.rows.map((row) => [row.installmentId, row]));
  const having = (what: "locked" | "settled"): string[] =>
    tuition.filter(({ id }) => facts(known.get(id))[what]).map(({ id }) => id);
  const free = terms.scholarshipPct === WHOLE;
  const monthly = free ? terms.baseMonthlyAmountCents : source.monthly;
  const byTotal = !free && source.byTotal === true;
  const end = contract.source.endsOn ?? source.end;
  return {
    ...NOT_ASKED,
    id: source.id,
    contractId: source.contractId ?? "",
    today,
    classes: source.classes,
    agreed: true,
    monthly,
    byTotal,
    start: source.start,
    end: "",
    first: tuition[0]?.due ?? source.start,
    terms: currentTerms(source),
    // Books, fee and loose charges are read here, by what they ask for.
    rows: mine.map((row) =>
      row.kind === "TUITION" ? row : { ...row, cents: row.cents - (row.own.discount ?? 0) },
    ),
    previous: "keep",
    risk: source.risk,
    scholarship:
      terms.scholarshipPct > 0
        ? { pct: terms.scholarshipPct, agreement: terms.scholarshipAgreement ?? "" }
        : null,
    fix: {
      key: keyOf(contract),
      locked: having("locked"),
      settled: having("settled"),
      apart: byTotal ? [] : tuition.filter(({ cents }) => cents !== monthly).map(({ id }) => id),
      had: Object.fromEntries(tuition.map((row) => [row.id, agreedTermsOf(row, source)])),
      end,
      lastDue: lastOf(tuition),
      whole: terms.baseMonthlyAmountCents,
      standardPct: terms.standardPunctualityDiscountPct,
      chargeable: contract.source.orderId !== null,
    },
  };
}

type Plan = { first: string; count: number };
/**
 * What is still to come laid out again: another first date moves all of it, and another number
 * takes the last ones out or adds after them. What was paid, negotiated or is owed stays.
 */
export function refit(state: SheetState, { first, count }: Plan): SheetState {
  const open = comingIn(state);
  const staying = tuitionIn(state.rows).length - open.length;
  const wanted = Math.max(0, Math.min(MAX_COUNT, count) - staying);
  const moves = open.length > 0 && first !== "" && first !== open[0]?.due;
  const kept = open.slice(0, wanted).map((row, index) => {
    if (!moves) return row;
    const due = addMonths(first, { months: index, day: dayOf(first) });
    return reshape(row, { patch: { due }, scope: state });
  });
  const gone = new Set(open.map(({ id }) => id));
  const rows = [...state.rows.filter(({ id }) => !gone.has(id)), ...kept];
  const before = tuitionIn(rows);
  const last = before.at(-1)?.due;
  const day = usualDay(before);
  const added = Array.from({ length: wanted - kept.length }, (_item, index) =>
    blank({
      enrollmentId: state.id,
      kind: "TUITION",
      due: last
        ? addMonths(last, { months: index + 1, day })
        : addMonths(state.first, { months: index, day: dayOf(state.first) }),
      cents: state.monthly ?? 0,
      today: state.today,
    }),
  );
  return { ...state, rows: [...rows, ...added] };
}

const pctOf = ({ scholarship }: SheetState): number => scholarship?.pct ?? 0;
/** The monthly amount before the scholarship: the one on record while it still gives this one. */
export function wholeOf(state: SheetState): number | null {
  const { monthly, fix } = state;
  const pct = pctOf(state);
  if (monthly === null || pct === 0 || pct === WHOLE) return monthly;
  const recorded = fix?.whole ?? null;
  return recorded !== null && priceAfterDiscountCents(recorded, pct) === monthly
    ? recorded
    : fullMonthly(monthly, pct);
}

/**
 * Another scholarship over the same full amount. With all of it nothing else is charged, except
 * what is already owed and an installment with an amount agreed only for it.
 */
export function withScholarship(state: SheetState, pct: number): SheetState {
  const whole = wholeOf(state);
  const agreement = state.scholarship?.agreement ?? "";
  if (pct === 0) return withoutScholarship(state, whole);
  // It never adds to the discount for paying on time.
  const terms = { ...state.terms, punctuality: null };
  if (pct === WHOLE) {
    const goes = (row: Charge): boolean =>
      row.kind === "TUITION" &&
      !row.canceled &&
      !isKept(state, row) &&
      (state.byTotal || row.cents === state.monthly);
    return {
      ...state,
      byTotal: false,
      wasMonthly: null,
      monthly: whole,
      rows: state.rows.filter((row) => !goes(row)),
      scholarship: { pct, agreement },
    };
  }
  const monthly = whole === null ? null : priceAfterDiscountCents(whole, pct);
  const next = withTerms({ ...state, scholarship: { pct, agreement } }, terms);
  return pctOf(state) === WHOLE ? { ...next, monthly } : withAmount(next, monthly);
}
function withoutScholarship(state: SheetState, whole: number | null): SheetState {
  const { fix } = state;
  const priced = pctOf(state) === WHOLE ? { ...state, monthly: whole } : withAmount(state, whole);
  const base = Math.max(0, (whole ?? 0) - (state.terms.discount ?? 0));
  const punctuality = fix?.standardPct
    ? base - priceAfterDiscountCents(base, fix.standardPct)
    : null;
  return withTerms({ ...priced, scholarship: null }, { ...state.terms, punctuality });
}

const same = (left: object | null, right: object | null): boolean =>
  JSON.stringify(left) === JSON.stringify(right);
/**
 * The same corrections over the contract as it is now, when somebody else changed it meanwhile.
 * What was paid or agreed since then is a fact, and stays.
 */
export function rebased(
  state: SheetState,
  { from, to }: { from: SheetState; to: SheetState },
): SheetState {
  const was = new Map(from.rows.map((row) => [row.id, row]));
  const is = new Map(state.rows.map((row) => [row.id, row]));
  const here = new Set(to.rows.map(({ id }) => id));
  const rows = to.rows.flatMap((row) => {
    const [before, typed] = [was.get(row.id), is.get(row.id)];
    if (!before || isLocked(to, row)) return [row];
    if (!typed) return [];
    return [
      {
        ...row,
        ...(typed.due !== before.due && { due: typed.due }),
        ...(typed.cents !== before.cents && { cents: typed.cents }),
      },
    ];
  });
  const added = state.rows.filter(({ id }) => !was.has(id) && !here.has(id));
  const price = state.monthly !== from.monthly || state.byTotal !== from.byTotal;
  return {
    ...to,
    end: state.end,
    ...(price && {
      monthly: state.monthly,
      byTotal: state.byTotal,
      wasMonthly: state.wasMonthly,
    }),
    ...(!same(state.scholarship, from.scholarship) && { scholarship: state.scholarship }),
    ...(!same(state.terms, from.terms) && { terms: state.terms }),
    rows: [...rows, ...added],
  };
}

/** Why the correction cannot be saved yet. */
export type FixBlocked = "period" | "monthly" | "amounts";
export function fixBlocked(
  state: SheetState,
  { start, end }: { start: string; end: string },
): FixBlocked | null {
  if (end <= start) return "period";
  // An old contract may say no amount at all, and its dates still change.
  const priced =
    typeof state.fix?.whole === "number" || TERM_NAMES.some((name) => state.terms[name]);
  if (!state.monthly && (priced || state.scholarship)) return "monthly";
  if (openIn(state).some(({ cents }) => cents === 0)) return "amounts";
  return null;
}
