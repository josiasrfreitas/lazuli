import {
  NO_TERMS,
  TERM_NAMES,
  addMonths,
  byDate,
  currentTerms,
  dayOf,
  duesFrom,
  hasReceipt,
  matchDues,
  monthKey,
  receivedOf,
  accountOf,
  remainingOf,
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
import type { ContinuityMoveInput } from "@lazuli/validators";
import type { BookChoice } from "./books";
import type { Payer } from "./payer-pick";
import type { SheetTarget } from "./store";
import type { LedgerExtras } from "./use-ledger-saving";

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
  } | null;
};

export type SheetState = {
  id: string;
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
  offer: null,
};
export type SheetDraft = { target: SheetTarget; state: SheetState };

/** The shortest reason the API takes for a free book. */
const REASON = 3;
const YEAR = 12;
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
/** A payment nobody described: it came in on the due date, and the method is not known. */
export function onDueReceipt(row: Charge): Receipt {
  return {
    id: row.receipts[0]?.id ?? crypto.randomUUID(),
    on: row.due,
    cents: row.cents,
    method: null,
  };
}

export function tuitionIn(rows: readonly Charge[]): Charge[] {
  return byDate(rows.filter(({ kind, canceled }) => kind === "TUITION" && !canceled));
}
export function firstOf(state: SheetState): string {
  return tuitionIn(state.rows)[0]?.due ?? state.first;
}

export function initialSheet(
  ledger: LedgerFacts,
  { mode, enrollmentId }: SheetTarget,
  today: string,
): SheetState {
  const source = ledger.enrollments.find(({ id }) => id === enrollmentId);
  const mine = byDate(ledger.charges.filter((row) => source && row.enrollmentId === source.id));
  const tuition = tuitionIn(mine);
  if (mode === "fix" && source) {
    const [first, last] = [tuition[0]?.due ?? source.start, tuition.at(-1)?.due ?? source.end];
    return {
      id: source.id,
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
  const id = crypto.randomUUID();
  const renewed = mode === "renew" ? source : undefined;
  const first = renewed
    ? addMonths(tuition.at(-1)?.due ?? renewed.end, 1)
    : addMonths(today, 1, USUAL_DAY);
  const monthly = renewed?.monthly ?? null;
  return {
    id,
    today,
    classes: [],
    agreed: true,
    monthly,
    start: "",
    end: "",
    first,
    terms: renewed ? currentTerms(renewed) : NO_TERMS,
    // The book is an option of the new enrollment: it never comes in by itself.
    rows: Array.from({ length: renewed ? tuition.length : YEAR }, (_, index) =>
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
  };
}

function isAutomatic({ receipts: [only, ...more], due, cents }: Charge): boolean {
  return only !== undefined && more.length === 0 && only.on === due && only.cents === cents;
}
/** Marks that follow the installment keep following it when its date or amount changes. */
function reshape(row: Charge, patch: { due?: string; cents?: number }, today: string): Charge {
  const next = { ...row, ...patch };
  next.past = next.due < today;
  if (isAutomatic(row))
    next.receipts = row.receipts.map((receipt) => ({
      ...receipt,
      on: next.due,
      cents: next.cents,
    }));
  return next;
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
      const due = addMonths(plan.first, index, dayOf(plan.first));
      const known = tuition[index];
      return known ? reshape(known, { due }, state.today) : blank({ ...base, due });
    });
    return { ...state, first: plan.first, rows: [...others, ...rows] };
  }
  const pool = [...tuition, ...state.loose];
  const dues = Array.from({ length: count }, (_, index) =>
    addMonths(plan.first, index, dayOf(plan.first)),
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
  return { ...priced, offer, terms: termsFor(offer, monthly) };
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
  return {
    ...state,
    monthly,
    terms: followingTerms(state, monthly ?? 0),
    rows: state.rows.map((row) =>
      row.kind === "TUITION" && row.cents === old && !(fixing && hasReceipt(row))
        ? reshape(row, { cents: monthly ?? 0 }, state.today)
        : row,
    ),
  };
}

/** Everything due until this day came in on time. In a new contract it also takes marks away. */
export function paidUntil(state: SheetState, until: string, fixing: boolean): SheetState {
  return {
    ...state,
    rows: state.rows.map((row) => {
      if (row.kind !== "TUITION" || row.canceled) return row;
      if (row.due <= until)
        return hasReceipt(row) ? row : { ...row, receipts: [onDueReceipt(row)] };
      return !fixing && isAutomatic(row) ? { ...row, receipts: [] } : row;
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
      return { ...reshape(row, shape, state.today), ...rest };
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
  const dues = duesFrom([row, ...after], due);
  return {
    state: {
      ...state,
      rows: state.rows.map((item) => {
        const next = dues.get(item.id);
        return next ? reshape(item, { due: next }, state.today) : item;
      }),
    },
    alone,
    count: after.length,
  };
}
export function reordered(state: SheetState, id: string, to: number): SheetState {
  const ids = tuitionIn(state.rows).map((row) => row.id);
  return { ...state, rows: reorder(state.rows, ids, { id, to }) };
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
    due: last ? addMonths(last.due, 1, usualDay(tuition)) : state.first,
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
  return { ...state, rows: [...state.rows.filter(({ kind }) => kind === "TUITION"), ...next] };
}
export type Missing = {
  id: string;
  kind: LedgerKind;
  name: string;
  what: "book" | "amount" | "reason";
};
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
/** What the save does besides the ledger. The class of a renewal is entered by the move. */
export function extrasOf(state: SheetState): LedgerExtras {
  const { going, classes, payer } = state;
  const sold = state.rows.flatMap(({ id }) => {
    const stageId = state.books[id];
    if (!stageId) return [];
    const seenPriceCents = state.prices[id] ?? null;
    const why = state.gifts[id];
    return why === undefined
      ? [{ stageIds: [stageId], seenPriceCents, chargeIds: [id] }]
      : [
          {
            stageIds: [stageId],
            seenPriceCents,
            chargeIds: [],
            enrollmentId: state.id,
            scholarshipAgreement: why.trim(),
          },
        ];
  });
  const from = classes[0]?.from;
  return {
    ...(sold.length > 0 && { books: sold }),
    ...(going?.room &&
      from && {
        move: {
          sourceProgressId: going.progressId,
          kind: going.kind,
          target: going.room.target,
          effectiveDate: from,
        },
      }),
    ...(payer && { payerId: payer.id }),
  };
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

export function enrollmentFrom(
  state: SheetState,
  known: LedgerEnrollment | undefined,
): LedgerEnrollment {
  const tuition = tuitionIn(state.rows);
  const first = tuition[0]?.due ?? state.first;
  const start = state.start || first;
  const kept = known && TERM_NAMES.every((name) => currentTerms(known)[name] === state.terms[name]);
  return {
    id: state.id,
    contractId: known?.contractId ?? null,
    classes: state.classes.filter(({ classId }) => classId !== ""),
    agreed: state.agreed,
    start,
    end: state.end || tuition.at(-1)?.due || addMonths(start, SEMESTER),
    endedOn: known?.endedOn ?? null,
    monthly: state.monthly,
    rules: kept ? known.rules : [{ from: null, terms: state.terms }],
    former: known?.former ?? [],
    credits: known?.credits ?? [],
    risk: state.risk,
  };
}

export function ledgerFrom(
  ledger: LedgerFacts,
  state: SheetState,
  { mode, enrollmentId }: SheetTarget,
): LedgerFacts {
  const known = ledger.enrollments.find(({ id }) => id === state.id);
  const enrollment = enrollmentFrom(state, known);
  const others = ledger.charges.filter((row) => row.enrollmentId !== state.id);
  const enrollments = [
    ...ledger.enrollments
      .filter(({ id }) => id !== state.id)
      .map((item) =>
        mode === "renew" && item.id === enrollmentId && state.previous === "end"
          ? { ...item, endedOn: state.today }
          : item,
      ),
    enrollment,
  ].toSorted((a, b) => a.start.localeCompare(b.start));
  return {
    ...ledger,
    enrollments,
    charges: [
      ...others,
      // A gift leaves no charge behind.
      ...state.rows
        .filter(({ id }) => !(id in state.gifts))
        .map((row) => ({ ...row, enrollmentId: state.id })),
      ...state.loose.map((row) => ({ ...row, enrollmentId: null })),
    ],
  };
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
};
export function sheetTotals(state: SheetState): SheetTotals {
  const active = state.rows.filter(({ canceled }) => !canceled);
  const tuition = tuitionIn(state.rows);
  const sum = (rows: readonly Charge[]): number => rows.reduce((all, row) => all + row.cents, 0);
  const discount = (state.terms.discount ?? 0) * tuition.length;
  const total = sum(active) - discount;
  return {
    tuition: sum(tuition) - discount,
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
    total,
    onTime: total - (state.terms.punctuality ?? 0) * tuition.length,
    received: active.reduce((all, row) => all + receivedOf(row), 0),
    missing: active.reduce(
      (all, row) => all + remainingOf(accountOf({ charges: active, enrollments: [] }, row)),
      0,
    ),
  };
}
