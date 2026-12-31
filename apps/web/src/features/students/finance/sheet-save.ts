import {
  byDate,
  hasReceipt,
  stayOutside,
  withPaidAddition,
  type Charge,
  type ClassStay,
  type LedgerEnrollment,
  type LedgerFacts,
} from "@lazuli/domain/student-ledger";
import type { LedgerSheet } from "@lazuli/validators";
import { endingOf, type Ending } from "./close-form";
import {
  discountOver,
  enrollmentFrom,
  extrasIn,
  isFree,
  lacksStage,
  tuitionIn,
  WHOLE,
  type SheetState,
} from "./sheet-state";
import { fullMonthly } from "./scholarship";
import { payerExtras } from "./payer";
import { agreedBefore } from "./sheet-initial";
import { confirmedSales } from "./sheet-resale";
import type { SheetTarget } from "./store";
import type { Ledger, LedgerExtras } from "./use-ledger-saving";

function scholarshipOf(state: SheetState): LedgerSheet["scholarship"] {
  if (!state.agreed) return undefined;
  const free = isFree(state);
  const pct = free ? WHOLE : (state.scholarship?.pct ?? 0);
  const monthly = free ? state.monthly : fullMonthly(state.monthly, pct);
  if (pct === 0 || !monthly) return undefined;
  const agreement = state.scholarship?.agreement.trim();
  return { pct, monthly, ...(agreement && { agreement }) };
}

/**
 * The enrollment of today ends today: what is late stays owed and what was to come is not charged.
 * A class with an entry already scheduled out of it goes on until that day.
 */
export function endingToday(ledger: Ledger, { state, target }: Scope): Ending | null {
  const enrollment = ledger.enrollments.find(({ id }) => id === target.enrollmentId);
  if (target.mode !== "renew" || state.previous !== "end" || !enrollment || enrollment.endedOn)
    return null;
  const awaited = Object.entries(ledger.details.openStays).filter(
    ([, { entries }]) => entries.length > 0,
  );
  return endingOf(ledger, {
    enrollment,
    today: state.today,
    newId: () => crypto.randomUUID(),
    form: {
      reason: "COMPLETED",
      on: state.today,
      overdue: "keep",
      picked: [],
      coming: "cancel",
      kept: [],
      books: "keep",
      fee: null,
      joined: null,
      leaves: Object.fromEntries(awaited.map(([id]) => [id, false])),
      payer: null,
    },
  });
}

/** Each class ends where the next one begins, when that day already came. */
function chained(classes: readonly ClassStay[], today: string): ClassStay[] {
  const rows = classes
    .filter(({ classId }) => classId !== "")
    .toSorted((left, right) => left.from.localeCompare(right.from));
  return rows.map((stay, index) => {
    const next = rows[index + 1]?.from;
    return stay.to === null && next && next <= today ? { ...stay, to: next } : stay;
  });
}

type Scope = { state: SheetState; target: SheetTarget };
/** Whether the student goes from the class of today to the new one, or to one still planned. */
const moves = ({ going, previous }: SheetState): boolean =>
  Boolean(going?.room) && previous === "keep";

/** The money written in the sheet, read by the terms of the contract as if it came in one by one. */
function withMoney(ledger: LedgerFacts, rows: readonly Charge[]): LedgerFacts {
  let next = ledger;
  for (const { id, receipts } of byDate(rows))
    for (const receipt of receipts)
      next = withPaidAddition(next, {
        ...receipt,
        chargeId: id,
        apart: { id: crypto.randomUUID(), description: "" },
      });
  return next;
}

function booksOf(state: SheetState, { details }: Ledger): NonNullable<LedgerExtras["books"]> {
  return state.rows.flatMap(({ id }) => {
    const stageId = state.books[id];
    if (!stageId) return [];
    const seenPriceCents = state.prices[id] ?? null;
    const why = state.gifts[id];
    const soldBeforeIds = confirmedSales(state, { id, sold: details.soldBooks });
    const book = {
      stageIds: [stageId],
      seenPriceCents,
      ...(soldBeforeIds.length > 0 && { soldBeforeIds }),
    };
    return why === undefined
      ? [{ ...book, chargeIds: [id] }]
      : [
          {
            ...book,
            chargeIds: [],
            enrollmentId: state.id,
            scholarshipAgreement: why.trim(),
          },
        ];
  });
}

/** The classes that have no stage of their own, each with the one studied in it. */
function stagesOf(
  state: SheetState,
  classes: readonly ClassStay[],
): NonNullable<LedgerSheet["stages"]> {
  const known = Object.entries(state.stages).filter(
    ([stayId, stageId]) => stageId !== "" && classes.some(({ id }) => id === stayId),
  );
  const stageId = state.going?.room?.stageId;
  const [stay] = classes;
  if (stageId && stay && !moves(state)) known.push([stay.id, stageId]);
  return known.map(([stayId, studied]) => ({ stayId, stageId: studied }));
}
function moveOf(state: SheetState): LedgerSheet["move"] {
  const { going, today } = state;
  if (!going?.room || !moves(state)) return undefined;
  const { target, same } = going.room;
  return {
    sourceProgressId: going.progressId,
    kind: going.kind,
    target,
    effectiveDate: same ? today : (state.classes[0]?.from ?? today),
  };
}
/** What it goes on from: the one being renewed, or the contract right before the one it completes. */
function renewedBy(ledger: LedgerFacts, { state, target }: Scope): string | null | undefined {
  if (target.mode === "renew") return target.enrollmentId;
  const known = state.known && ledger.enrollments.find(({ id }) => id === state.id);
  const before = known ? agreedBefore(ledger, known) : undefined;
  const between = ledger.enrollments.some(
    ({ start }) => before && known && start > before.start && start < known.start,
  );
  return between ? undefined : before?.id;
}
function sheetOf(
  { state, renews }: { state: SheetState; renews: string | null | undefined },
  classes: readonly ClassStay[],
): LedgerSheet {
  const { today } = state;
  const { start } = enrollmentFrom(state);
  const stages = stagesOf(state, classes);
  const move = moveOf(state);
  const scholarship = scholarshipOf(state);
  const order = extrasIn(state.rows).flatMap(({ id }) => (id in state.gifts ? [] : [id]));
  return {
    enrollmentId: state.id,
    agreedOn: start < today ? start : today,
    ...(renews && { renews }),
    ...(scholarship && { scholarship }),
    ...(stages.length > 0 && { stages }),
    ...(move && { move }),
    ...(state.dragged && order.length > 0 && { order }),
  };
}

/** What is on record stays; the contract says the period and what is agreed. */
function agreedIn(
  { endOfDay, ...known }: LedgerEnrollment,
  { contractId, agreed, monthly, byTotal, rules, start, end }: LedgerEnrollment,
): LedgerEnrollment {
  return {
    ...known,
    ...(endOfDay !== undefined && end === known.end && { endOfDay }),
    contractId,
    agreed,
    monthly,
    ...(byTotal && { byTotal }),
    rules,
    start,
    end,
  };
}

/** The class of today only changes of stage, and one still planned has nobody in it yet. */
function enteredIn({ going, classes, today }: SheetState): ClassStay[] {
  const room = going?.room;
  const entered = !room || (!room.same && "classId" in room.target);
  return entered ? chained(classes, today) : [];
}
/** The class of today ends the day the new one begins. */
function leaving(
  { enrollments }: LedgerFacts,
  { stayId, on }: { stayId: string | undefined; on: string },
): LedgerEnrollment[] {
  return enrollments.map((row) => ({
    ...row,
    classes: row.classes.map((stay) => (stay.id === stayId ? { ...stay, to: on } : stay)),
  }));
}
/** The day the student left the class of today for the new one, when it already came. */
function leftOn(state: SheetState, classes: readonly ClassStay[]): string | null {
  const from = moves(state) ? classes[0]?.from : undefined;
  return from !== undefined && from <= state.today ? from : null;
}

/** The whole save of a new or a renewed enrollment: one change, which is undone at once. */
export function savingOf(
  ledger: Ledger,
  scope: Scope,
): { next: LedgerFacts; extras: LedgerExtras } {
  const { state } = scope;
  const { going, payer } = state;
  const ending = endingToday(ledger, scope);
  const classes = enteredIn(state);
  const whole = { ...enrollmentFrom(state), classes };
  const known = state.known ? ledger.enrollments.find(({ id }) => id === state.id) : undefined;
  const enrollment = known ? agreedIn(known, whole) : whole;
  const before: LedgerFacts = ending ? ending.next : ledger;
  const on = leftOn(state, classes);
  const others = on === null ? before.enrollments : leaving(before, { stayId: going?.leaves, on });
  const enrollments = [...others.filter(({ id }) => id !== known?.id), enrollment].toSorted(
    (left, right) => left.start.localeCompare(right.start),
  );
  // A gift leaves no charge behind.
  const rows = state.rows.filter(({ id }) => !(id in state.gifts));
  const bare = rows.map((row) => ({
    ...row,
    enrollmentId: state.id,
    receipts: [],
    settled: null,
  }));
  const books = booksOf(state, ledger);
  return {
    next: withMoney(
      { ...before, enrollments, charges: [...before.charges, ...bare] },
      rows.filter((row) => hasReceipt(row)),
    ),
    extras: {
      sheet: sheetOf({ state, renews: renewedBy(ledger, scope) }, classes),
      ...(ending && { closing: ending.closing }),
      ...(books.length > 0 && { books }),
      ...payerExtras(payer),
    },
  };
}

/** Why the sheet cannot be saved yet, besides what its lines lack. */
export type Blocked =
  | "monthly"
  | "total"
  | "amounts"
  | "free-monthly"
  | "no-installments"
  | "discount"
  | "period"
  | "class-outside"
  | "class-past"
  | "class-later"
  | "class-planned"
  | "stage"
  | "received-later";
type Period = Pick<LedgerEnrollment, "start" | "end">;
function chosenProblem(state: SheetState, period: Period): Blocked | null {
  const { today } = state;
  const chosen = state.classes.filter(({ classId }) => classId !== "");
  if (chosen.some((stay) => stayOutside(stay, period))) return "class-outside";
  if (moves(state) && chosen.some(({ from }) => from < today)) return "class-past";
  return chosen.length > 1 && chosen.some(({ from }) => from > today) ? "class-later" : null;
}
function classProblem(state: SheetState, period: Period): Blocked | null {
  const room = state.going?.room;
  if (state.previous === "end" && room && (room.same || !("classId" in room.target)))
    return "class-planned";
  if (state.known)
    return state.classes.some((stay) => stayOutside(stay, period)) ? "class-outside" : null;
  return room?.same ? null : chosenProblem(state, period);
}
const unpriced = ({ byTotal }: SheetState): Blocked => (byTotal ? "total" : "monthly");
const lacksAmount = ({ byTotal, rows }: SheetState): boolean =>
  byTotal && tuitionIn(rows).some(({ cents }) => cents === 0);
function agreementProblem(state: SheetState): Blocked | null {
  if (!state.agreed) return null;
  const free = isFree(state);
  if (!free && tuitionIn(state.rows).length === 0) return "no-installments";
  if (!state.monthly) return free ? "free-monthly" : unpriced(state);
  if (lacksAmount(state)) return "amounts";
  return !free && discountOver(state) ? "discount" : null;
}
export function blockedBy(state: SheetState): Blocked | null {
  const { start, end } = enrollmentFrom(state);
  if (end < start) return "period";
  const inClass = classProblem(state, { start, end });
  if (inClass) return inClass;
  if (lacksStage(state)) return "stage";
  const inAgreement = agreementProblem(state);
  if (inAgreement) return inAgreement;
  const later = state.rows.some(({ receipts }) => receipts.some(({ on }) => on > state.today));
  return later ? "received-later" : null;
}
/** Who pays is asked once something is charged and nobody on record would pay it. */
export const chargesSomeone = (state: SheetState): boolean =>
  state.agreed || state.rows.some(({ id }) => !(id in state.gifts));
