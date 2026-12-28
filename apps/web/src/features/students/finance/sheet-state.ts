import {
  NO_TERMS,
  TERM_NAMES,
  addMonths,
  byDate,
  currentTerms,
  dayOf,
  duesFrom,
  hasReceipt,
  lastOnTime,
  matchDues,
  monthKey,
  monthsBetween,
  receivedOf,
  reorder,
  type Charge,
  type ClassStay,
  type LedgerEnrollment,
  type LedgerFacts,
  type LedgerKind,
  type LedgerTerms,
  type Receipt,
} from "@lazuli/domain/student-ledger";
import { priceAfterDiscountCents } from "@lazuli/domain";
import type { ContinuityMoveInput, StudentLedger } from "@lazuli/validators";
import type { BookChoice } from "./books";
import type { Payer } from "./payer";
import type { SheetTarget } from "./store";

/** How a renewed student goes on. Null while nobody, not even the suggestion, answered. */
export type Going = {
  progressId: string;
  kind: ContinuityMoveInput["kind"];
  /** The class chosen, open or only planned; without one it stays pending. */
  room: {
    key: string;
    target: ContinuityMoveInput["target"];
    opensOn: string;
    closesOn: string;
    /** The personalized class the student is already in: only the stage changes. */
    same: boolean;
    /** The stage studied there, for a class that has none of its own. */
    stageId: string | null;
  } | null;
  /** The class of today, which the student leaves for the new one. */
  leaves: string;
};

export type SheetState = {
  id: string;
  /** Of the contract to be made with it. */
  contractId: string;
  today: string;
  classes: ClassStay[];
  /** False while the enrollment has no contract: only the period and whatever else exists. */
  agreed: boolean;
  monthly: number | null;
  /** Empty follows the installments; once typed, it is never moved by anything else. */
  start: string;
  end: string;
  /** Used while there is no installment to read them from. */
  first: string;
  terms: LedgerTerms;
  rows: Charge[];
  /** Payments whose installment is gone. They wait here, and are saved without a contract. */
  loose: Charge[];
  previous: "keep" | "end";
  risk: boolean;
  going: Going | null;
  /** The person answered about the class, so no suggestion replaces it. */
  goingByHand: boolean;
  /** Catalog books, by the line that charges them. */
  books: Record<string, string>;
  /** What each of them costs, as the screen said when it was chosen. */
  prices: Record<string, number | null>;
  /** Why a catalog book goes out for nothing, by its line. Being here is what makes it free. */
  gifts: Record<string, string>;
  /** Asked only when the record has nobody. */
  payer: Payer | null;
  /** Part of the tuition nobody charges; without any installment it is all of it. */
  scholarship: { pct: number; agreement: string } | null;
  /** By class, the stage studied in the ones that have none of their own. */
  stages: Record<string, string>;
  /** Somebody dragged the books and the fee, so their order is kept too. */
  dragged: boolean;
  /** It is on record without a contract: only the period and what is agreed are written here. */
  known: boolean;
  /** The school's terms, once a new contract started from them. */
  offer: SchoolTerms | null;
};
/** What the school offers a new contract: the tuition, and the terms that go with any tuition. */
export type SchoolTerms = {
  monthly: number;
  lateFee: number | null;
  interestPct: number;
  punctualityPct: number;
};
const NOT_ASKED = {
  going: null,
  goingByHand: false,
  books: {},
  prices: {},
  gifts: {},
  payer: null,
  scholarship: null,
  stages: {},
  dragged: false,
  known: false,
  offer: null,
};
export type SheetDraft = { target: SheetTarget; state: SheetState };

/** The shortest reason the API takes for a free book. */
const REASON = 3;
export const YEAR = 12;
const SEMESTER = 5;
const USUAL_DAY = 10;
export const MAX_COUNT = 60;

type Blank = { enrollmentId: string; kind: LedgerKind; due: string; cents: number; today: string };
function blank({ today, ...row }: Blank): Charge {
  return {
    ...row,
    id: crypto.randomUUID(),
    description: "",
    own: {},
    credits: [],
    receipts: [],
    settled: null,
    canceled: false,
    past: row.due < today,
  };
}
/** What a charge asks from who pays it on time. */
function onTimeCents({ kind, cents }: Charge, { discount, punctuality }: LedgerTerms): number {
  return kind === "TUITION" ? Math.max(0, cents - (discount ?? 0) - (punctuality ?? 0)) : cents;
}
type Terms = Pick<SheetState, "today" | "terms">;
/** A payment nobody described: it came in on time, and the method is not known. */
export function onDueReceipt(row: Charge, { today, terms }: Terms): Receipt {
  return {
    id: row.receipts[0]?.id ?? crypto.randomUUID(),
    // Whoever says that a coming one is paid received it by today.
    on: row.due < today ? row.due : today,
    cents: onTimeCents(row, terms),
    method: null,
  };
}
/** What is still missing of a charge with this money, before anybody counts late fee and interest. */
export function leftOf(row: Charge, { terms }: Pick<SheetState, "terms">): number {
  const last = row.receipts.at(-1);
  const late = last !== undefined && last.on > lastOnTime(row.due);
  const asked = onTimeCents(row, late ? { ...terms, punctuality: null } : terms);
  return Math.max(0, asked - receivedOf(row));
}

export function tuitionIn(rows: readonly Charge[]): Charge[] {
  return byDate(rows.filter(({ kind, canceled }) => kind === "TUITION" && !canceled));
}
export function firstOf(state: SheetState): string {
  return tuitionIn(state.rows)[0]?.due ?? state.first;
}

export function initialSheet(
  ledger: LedgerFacts & { details?: Pick<StudentLedger["details"], "contracts"> },
  { mode, enrollmentId, combine }: SheetTarget,
  today: string,
): SheetState {
  const source = ledger.enrollments.find(({ id }) => id === enrollmentId);
  const mine = byDate(ledger.charges.filter((row) => source && row.enrollmentId === source.id));
  const tuition = tuitionIn(mine);
  if (mode === "fix" && source) {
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
    };
  }
  if (combine && source) return firstContract(source, today);
  const id = crypto.randomUUID();
  const renewed = mode === "renew" ? source : undefined;
  const first = renewed
    ? addMonths(tuition.at(-1)?.due ?? renewed.end, 1)
    : addMonths(today, { months: 1, day: USUAL_DAY });
  const monthly = renewed?.monthly ?? null;
  const agreement = renewed && ledger.details?.contracts[renewed.id];
  const free = agreement?.scholarshipPct === WHOLE;
  return {
    id,
    contractId: crypto.randomUUID(),
    today,
    classes: [],
    agreed: true,
    monthly,
    start: "",
    end: "",
    first,
    terms: renewed ? currentTerms(renewed) : NO_TERMS,
    // The book is an option of the new enrollment: it never comes in by itself.
    rows: Array.from({ length: free ? 0 : installmentsOf(renewed, tuition.length) }, (_, index) =>
      blank({
        enrollmentId: id,
        kind: "TUITION",
        due: addMonths(first, index),
        cents: monthly ?? 0,
        today,
      }),
    ),
    loose: [],
    previous: "keep",
    risk: false,
    ...NOT_ASKED,
    scholarship: agreement?.scholarshipPct
      ? { pct: agreement.scholarshipPct, agreement: agreement.scholarshipAgreement ?? "" }
      : null,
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
  return open ? state : replan(state, { first: start, count: installmentsOf(source, 0) }, false);
}

/** As many as before; without any before, one for each month of the period. */
function installmentsOf(renewed: LedgerEnrollment | undefined, before: number): number {
  if (!renewed) return YEAR;
  if (before > 0) return before;
  const months = monthsBetween(renewed.start, renewed.end) + 1;
  return Math.min(MAX_COUNT, Math.max(1, months));
}

function isAutomatic(row: Charge, scope: Terms): boolean {
  const [only, ...more] = row.receipts;
  if (!only || more.length > 0) return false;
  const usual = onDueReceipt(row, scope);
  return only.on === usual.on && only.cents === usual.cents;
}
/** Marks that follow the installment keep following it when its date or amount changes. */
function reshape(row: Charge, patch: { due?: string; cents?: number }, scope: Terms): Charge {
  const next = { ...row, ...patch };
  next.past = next.due < scope.today;
  if (isAutomatic(row, scope)) next.receipts = [onDueReceipt(next, scope)];
  return next;
}
/** The same for other terms: who paid on time paid what they say. */
export function withTerms(state: SheetState, terms: LedgerTerms): SheetState {
  return {
    ...state,
    terms,
    rows: state.rows.map((row) =>
      isAutomatic(row, state)
        ? { ...row, receipts: [onDueReceipt(row, { ...state, terms })] }
        : row,
    ),
  };
}

/** Another first date or another number of installments. No registered payment is lost. */
export function replan(
  state: SheetState,
  plan: { first: string; count: number },
  fixing: boolean,
): SheetState {
  const tuition = tuitionIn(state.rows);
  const count = Math.min(MAX_COUNT, plan.count);
  const others = state.rows.filter((row) => !tuition.includes(row));
  const base = {
    enrollmentId: state.id,
    kind: "TUITION" as const,
    cents: state.monthly ?? 0,
    today: state.today,
  };
  if (!fixing) {
    const rows = Array.from({ length: count }, (_, index) => {
      const due = addMonths(plan.first, { months: index, day: dayOf(plan.first) });
      const known = tuition[index];
      return known ? reshape(known, { due }, state) : blank({ ...base, due });
    });
    // Installments to pay are the end of a full scholarship.
    const charged = count > 0 && state.scholarship?.pct === WHOLE;
    return {
      ...state,
      first: plan.first,
      rows: [...others, ...rows],
      ...(charged && { scholarship: null }),
    };
  }
  const pool = [...tuition, ...state.loose];
  const dues = Array.from({ length: count }, (_, index) =>
    addMonths(plan.first, { months: index, day: dayOf(plan.first) }),
  );
  // The charge travels with its payment, so the history reads "moved", never "removed and new".
  const rows = matchDues(pool, dues).map((known, index) => {
    const due = dues[index] ?? plan.first;
    return known ? { ...known, due, canceled: false } : blank({ ...base, due });
  });
  const kept = new Set(rows.map(({ id }) => id));
  return {
    ...state,
    first: plan.first,
    rows: [...others, ...rows],
    loose: pool.filter((row) => hasReceipt(row) && !kept.has(row.id)),
  };
}

const WHOLE = 100;
function termsFor(
  { lateFee, interestPct, punctualityPct }: SchoolTerms,
  monthly: number,
): LedgerTerms {
  return {
    ...NO_TERMS,
    lateFee,
    interest: Math.round((monthly * interestPct) / WHOLE),
    punctuality: monthly - priceAfterDiscountCents(monthly, punctualityPct),
  };
}
/** Late as it may arrive, the offer never replaces an amount or a term somebody wrote. */
export function withOffer(state: SheetState, offer: SchoolTerms | null): SheetState {
  const blankTerms = TERM_NAMES.every((name) => state.terms[name] === null);
  if (!offer || !state.agreed || state.monthly !== null || !blankTerms) return state;
  const { monthly } = offer;
  const priced = withAmount(state, monthly, false);
  return { ...withTerms(priced, termsFor(offer, monthly)), offer };
}
/** The school's percentages follow the tuition, except where another amount was typed. */
function followingTerms({ offer, terms, monthly: old }: SheetState, monthly: number): LedgerTerms {
  if (!offer) return terms;
  const [was, is] = [termsFor(offer, old ?? 0), termsFor(offer, monthly)];
  const kept = { ...terms };
  for (const name of TERM_NAMES) if (terms[name] === was[name]) kept[name] = is[name];
  return kept;
}

export function withAmount(state: SheetState, monthly: number | null, fixing: boolean): SheetState {
  const old = state.monthly ?? 0;
  const rows = state.rows.map((row) =>
    row.kind === "TUITION" && row.cents === old && !(fixing && hasReceipt(row))
      ? reshape(row, { cents: monthly ?? 0 }, state)
      : row,
  );
  return withTerms({ ...state, monthly, rows }, followingTerms(state, monthly ?? 0));
}

/** Everything due until this day came in on time. In a new contract it also takes marks away. */
export function paidUntil(state: SheetState, until: string, fixing: boolean): SheetState {
  return {
    ...state,
    rows: state.rows.map((row) => {
      if (row.kind !== "TUITION" || row.canceled) return row;
      if (row.due <= until)
        return hasReceipt(row) ? row : { ...row, receipts: [onDueReceipt(row, state)] };
      return !fixing && isAutomatic(row, state) ? { ...row, receipts: [] } : row;
    }),
  };
}
/** The last month of an unbroken run of paid installments. */
export function runPaid(rows: readonly Charge[]): string {
  let last = "";
  for (const row of tuitionIn(rows)) {
    if (!hasReceipt(row)) break;
    last = row.due;
  }
  return last;
}

export function patched(state: SheetState, id: string, patch: Partial<Charge>): SheetState {
  return {
    ...state,
    rows: state.rows.map((row) => {
      if (row.id !== id) return row;
      const { due, cents, ...rest } = patch;
      const shape = {
        ...(due === undefined ? {} : { due }),
        ...(cents === undefined ? {} : { cents }),
      };
      return { ...reshape(row, shape, state), ...rest };
    }),
  };
}

export type Moved = { state: SheetState; alone: SheetState; count: number };
/** One installment goes to another month and the ones after it keep their distance. */
export function moved(state: SheetState, id: string, due: string, fixing: boolean): Moved {
  const alone = patched(state, id, { due });
  const row = state.rows.find((item) => item.id === id);
  const sameMonth = row !== undefined && monthKey(row.due) === monthKey(due);
  if (!row || row.kind !== "TUITION" || sameMonth) return { state: alone, alone, count: 0 };
  const after = tuitionIn(state.rows).filter(
    (item) => item.id !== id && item.due >= row.due && !(fixing && hasReceipt(item)),
  );
  const dues = duesFrom([row, ...after], { first: due });
  return {
    state: {
      ...state,
      rows: state.rows.map((item) => {
        const next = dues.get(item.id);
        return next ? reshape(item, { due: next }, state) : item;
      }),
    },
    alone,
    count: after.length,
  };
}
export function reordered(state: SheetState, id: string, to: number): SheetState {
  const ids = tuitionIn(state.rows).map((row) => row.id);
  return { ...state, rows: reorder(state.rows, { ids, id, to }) };
}
export function removed(state: SheetState, id: string, fixing: boolean): SheetState {
  const row = state.rows.find((item) => item.id === id);
  return {
    ...state,
    rows: state.rows.filter((item) => item.id !== id),
    loose: fixing && row && hasReceipt(row) ? [...state.loose, row] : state.loose,
  };
}
/** The day most installments fall on. */
function usualDay(rows: readonly Charge[]): number | undefined {
  const counts = new Map<number, number>();
  for (const { due } of rows) counts.set(dayOf(due), (counts.get(dayOf(due)) ?? 0) + 1);
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0];
}
export function addedInstallment(state: SheetState): SheetState {
  const tuition = tuitionIn(state.rows);
  const last = tuition.at(-1);
  const next = blank({
    enrollmentId: state.id,
    kind: "TUITION",
    due: last ? addMonths(last.due, { months: 1, day: usualDay(tuition) }) : state.first,
    cents: state.monthly ?? last?.cents ?? 0,
    today: state.today,
  });
  return { ...state, rows: [...state.rows, next] };
}
export function addedExtra(state: SheetState, kind: LedgerKind): SheetState {
  const { id: enrollmentId, today } = state;
  return {
    ...state,
    rows: [...state.rows, blank({ enrollmentId, kind, due: firstOf(state), cents: 0, today })],
  };
}
/** Another book brings its own price; a name typed by hand keeps the amount. */
export function withBook(
  state: SheetState,
  { id, choice, price }: { id: string; choice: BookChoice; price: number | null },
): SheetState {
  const { [id]: _was, ...books } = state.books;
  const named = patched(state, id, {
    description: choice.name,
    ...(choice.stageId && price !== null && !(id in state.gifts) ? { cents: price } : {}),
  });
  const next = {
    ...named,
    books: choice.stageId ? { ...books, [id]: choice.stageId } : books,
    prices: { ...state.prices, [id]: price },
  };
  return choice.stageId ? next : withPrice(next, id, choice.name ? priceOf(next, id) : null);
}
function priceOf({ rows }: SheetState, id: string): number | null {
  return rows.find((row) => row.id === id)?.cents || null;
}
/** Zero typed on a catalog book is a gift, and asks why; an empty amount is still to be filled. */
export function withPrice(state: SheetState, id: string, cents: number | null): SheetState {
  const { [id]: why, ...gifts } = state.gifts;
  const free = cents === 0 && state.books[id] !== undefined;
  return {
    ...patched(state, id, { cents: cents ?? 0, ...(free && { receipts: [], settled: null }) }),
    gifts: free ? { ...gifts, [id]: why ?? "" } : gifts,
  };
}

type RoomPick = { going: Going; name: string; from: string; byHand: boolean };
/** The renewal has one class, the next one; a planned class is known by its plan until it opens. */
export function goingTo(state: SheetState, { going, name, from, byHand }: RoomPick): SheetState {
  const { room } = going;
  return {
    ...state,
    going,
    goingByHand: byHand,
    classes: room
      ? [
          {
            id: state.classes[0]?.id ?? crypto.randomUUID(),
            classId: room.key,
            name,
            from,
            to: null,
          },
        ]
      : [],
  };
}
/** Books, fee and loose charges, in the order they were written: a new date never moves the line. */
export function extrasIn(rows: readonly Charge[]): Charge[] {
  return rows.filter(({ kind }) => kind !== "TUITION");
}
/** Books, fee and loose charges keep their dates wherever they go; only the order is new. */
export function rearranged(state: SheetState, id: string, to: number): SheetState {
  const extras = extrasIn(state.rows);
  const from = extras.findIndex((row) => row.id === id);
  if (from === -1 || to < 0 || to >= extras.length) return state;
  const next = extras.toSpliced(from, 1).toSpliced(to, 0, extras[from]!);
  const tuition = state.rows.filter(({ kind }) => kind === "TUITION");
  return { ...state, dragged: true, rows: [...tuition, ...next] };
}
export type Missing = {
  id: string;
  kind: LedgerKind;
  name: string;
  what: "book" | "amount" | "reason";
};
/** A class without a stage of its own still waits for the one the student studies in it. */
export const lacksStage = ({ classes, stages }: SheetState): boolean =>
  classes.some(({ id }) => stages[id] === "");
/** What the first unfinished new line lacks, in the order it is written. */
export function unfinished(state: SheetState, known: SheetState): Missing | null {
  const before = new Set(known.rows.map(({ id }) => id));
  for (const { id, kind, cents, description } of state.rows) {
    if (kind === "TUITION" || before.has(id)) continue;
    const line = { id, kind, name: description.trim() };
    if (kind === "MATERIAL" && !description.trim()) return { ...line, what: "book" };
    const why = state.gifts[id];
    if (cents === 0 && why === undefined) return { ...line, what: "amount" };
    if (cents === 0 && (why ?? "").trim().length < REASON) return { ...line, what: "reason" };
  }
  return null;
}
/** With the enrollment, or later when the class only opens after it. */
export function firstDayIn({ opensOn }: { opensOn: string }, start: string): string {
  return start > opensOn ? start : opensOn;
}
/** The class takes students only between these days. */
export function outsideRoom({ going, classes: [stay] }: SheetState): Going["room"] {
  const room = going?.room;
  if (!room || !stay) return null;
  return stay.from < room.opensOn || stay.from > room.closesOn ? room : null;
}
/** The contract is a part like the others: it comes in with a year of installments, or goes out. */
export function withAgreement(state: SheetState, agreed: boolean, fixing: boolean): SheetState {
  if (agreed) {
    const first = state.first < state.start ? state.start : state.first;
    return replan({ ...state, agreed }, { first, count: YEAR }, false);
  }
  const enrollment = enrollmentFrom(state, undefined);
  const without = tuitionIn(state.rows).reduce((all, row) => removed(all, row.id, fixing), state);
  return { ...without, agreed, monthly: null, start: enrollment.start, end: enrollment.end };
}
export function putBack(state: SheetState, id: string): SheetState {
  const row = state.loose.find((item) => item.id === id);
  if (!row) return state;
  return {
    ...state,
    rows: [...state.rows, row],
    loose: state.loose.filter((item) => item.id !== id),
  };
}

/**
 * Nothing is charged for the tuition: its amount is only what the scholarship is about. Always
 * somebody's choice, or of the contract before; having no installments does not say it.
 */
export const isFree = (state: SheetState): boolean =>
  state.agreed && state.scholarship?.pct === WHOLE && tuitionIn(state.rows).length === 0;
export const asFree = (state: SheetState): SheetState => ({
  ...replan(state, { first: state.first, count: 0 }, false),
  scholarship: { pct: WHOLE, agreement: "" },
});

export function enrollmentFrom(
  state: SheetState,
  known: LedgerEnrollment | undefined,
): LedgerEnrollment {
  const tuition = tuitionIn(state.rows);
  const first = tuition[0]?.due ?? state.first;
  const start = state.start || first;
  const kept = known && TERM_NAMES.every((name) => currentTerms(known)[name] === state.terms[name]);
  const free = !known && isFree(state);
  const rules = known || state.agreed ? [{ from: null, terms: free ? NO_TERMS : state.terms }] : [];
  return {
    id: state.id,
    contractId: known ? known.contractId : state.agreed ? state.contractId : null,
    classes: state.classes.filter(({ classId }) => classId !== ""),
    agreed: state.agreed,
    start,
    end: state.end || tuition.at(-1)?.due || addMonths(start, SEMESTER),
    endedOn: known?.endedOn ?? null,
    monthly: free ? null : state.monthly,
    rules: kept ? known.rules : rules,
    former: known?.former ?? [],
    credits: known?.credits ?? [],
    risk: state.risk,
  };
}

export type TooMuch = { term: "discount" | "punctuality"; monthly: number };
/** The discount that takes more than there is to pay, and the tuition it does not fit in. */
export function discountOver({ monthly, terms, rows }: SheetState): TooMuch | null {
  if (!monthly) return null;
  const discount = terms.discount ?? 0;
  const least = Math.min(monthly, ...tuitionIn(rows).flatMap(({ cents }) => cents || []));
  if (discount > least) return { term: "discount", monthly: least };
  return discount + (terms.punctuality ?? 0) > monthly ? { term: "punctuality", monthly } : null;
}

export type SheetTotals = {
  tuition: number;
  count: number;
  /** `open` is still without its amount, so it is not in the total yet. */
  extras: { id: string; kind: LedgerKind; name: string; cents: number; open: boolean }[];
  total: number;
  onTime: number;
  received: number;
  missing: number;
  /** A full scholarship, which is not the same as nothing written yet. */
  free: boolean;
};
export function sheetTotals(state: SheetState): SheetTotals {
  const active = state.rows.filter(({ canceled }) => !canceled);
  const tuition = tuitionIn(state.rows);
  // Each one stops at nothing: a discount is never money the school owes.
  const sum = (rows: readonly Charge[], terms: LedgerTerms): number =>
    rows.reduce((all, row) => all + onTimeCents(row, terms), 0);
  const always = { ...state.terms, punctuality: null };
  return {
    tuition: sum(tuition, always),
    count: tuition.length,
    extras: active
      .filter(({ kind }) => kind !== "TUITION")
      .map(({ id, kind, description, cents }) => ({
        id,
        kind,
        name: description,
        cents,
        open: cents === 0 && !(id in state.gifts),
      })),
    total: sum(active, always),
    onTime: sum(active, state.terms),
    received: active.reduce((all, row) => all + receivedOf(row), 0),
    missing: active.reduce((all, row) => all + leftOf(row, state), 0),
    free: isFree(state),
  };
}
