import { priceAfterDiscountCents } from "@lazuli/domain";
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
  type SheetState,
} from "./sheet-state";
import { payerExtras } from "./payer";
import type { SheetTarget } from "./store";
import type { Ledger, LedgerExtras } from "./use-ledger-saving";

const WHOLE = 100;
/** Rounding hides a few cents of the amount before the scholarship. */
const NEAR = [0, 1, -1, 2, -2];

/** The monthly amount before the scholarship that leaves exactly this one, or null. */
export function fullMonthly(monthly: number | null, pct: number): number | null {
  if (!monthly || pct >= WHOLE) return null;
  const about = Math.round(monthly / (1 - pct / WHOLE));
  return (
    NEAR.map((step) => about + step).find(
      (cents) => priceAfterDiscountCents(cents, pct) === monthly,
    ) ?? null
  );
}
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

function booksOf(state: SheetState): NonNullable<LedgerExtras["books"]> {
  return state.rows.flatMap(({ id }) => {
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
}

function sheetOf({ state, target }: Scope, classes: readonly ClassStay[]): LedgerSheet {
  const { going, today, stages } = state;
  const { start } = enrollmentFrom(state, undefined);
  const room = going?.room;
  const [stay] = classes;
  const moving = moves(state);
  const known = Object.entries(stages).filter(
    ([stayId, stageId]) => stageId !== "" && classes.some(({ id }) => id === stayId),
  );
  if (room?.stageId && stay && !moving) known.push([stay.id, room.stageId]);
  const scholarship = scholarshipOf(state);
  const order = extrasIn(state.rows).flatMap(({ id }) => (id in state.gifts ? [] : [id]));
  return {
    enrollmentId: state.id,
    agreedOn: start < today ? start : today,
    ...(target.mode === "renew" && target.enrollmentId && { renews: target.enrollmentId }),
    ...(scholarship && { scholarship }),
    ...(known.length > 0 && {
      stages: known.map(([stayId, stageId]) => ({ stayId, stageId })),
    }),
    ...(going &&
      room &&
      moving && {
        move: {
          sourceProgressId: going.progressId,
          kind: going.kind,
          target: room.target,
          effectiveDate: room.same ? today : (state.classes[0]?.from ?? today),
        },
      }),
    ...(state.dragged && order.length > 0 && { order }),
  };
}

/** What is on record stays; the contract says the period and what is agreed. */
function agreedIn(
  { endOfDay, ...known }: LedgerEnrollment,
  { contractId, agreed, monthly, rules, start, end }: LedgerEnrollment,
): LedgerEnrollment {
  return {
    ...known,
    ...(endOfDay !== undefined && end === known.end && { endOfDay }),
    ...{ contractId, agreed, monthly, rules, start, end },
  };
}

/** The whole save of a new or a renewed enrollment: one change, which is undone at once. */
export function savingOf(
  ledger: Ledger,
  scope: Scope,
): { next: LedgerFacts; extras: LedgerExtras } {
  const { state } = scope;
  const { going, today, payer } = state;
  const ending = endingToday(ledger, scope);
  const room = going?.room;
  // The class of today only changes of stage, and one still planned has nobody in it yet.
  const entered = !room || (!room.same && "classId" in room.target);
  const classes = entered ? chained(state.classes, today) : [];
  const whole = { ...enrollmentFrom(state, undefined), classes };
  const known = state.known ? ledger.enrollments.find(({ id }) => id === state.id) : undefined;
  const enrollment = known ? agreedIn(known, whole) : whole;
  const before: LedgerFacts = ending ? ending.next : ledger;
  const leftOn = room && entered && moves(state) ? (classes[0]?.from ?? null) : null;
  const enrollments = [
    ...before.enrollments
      .filter(({ id }) => id !== known?.id)
      .map((row) =>
        leftOn !== null && leftOn <= today
          ? {
              ...row,
              classes: row.classes.map((stay) =>
                stay.id === going?.leaves ? { ...stay, to: leftOn } : stay,
              ),
            }
          : row,
      ),
    enrollment,
  ].toSorted((a, b) => a.start.localeCompare(b.start));
  // A gift leaves no charge behind.
  const rows = state.rows.filter(({ id }) => !(id in state.gifts));
  const bare = rows.map((row) => ({
    ...row,
    enrollmentId: state.id,
    receipts: [],
    settled: null,
  }));
  const books = booksOf(state);
  return {
    next: withMoney(
      { ...before, enrollments, charges: [...before.charges, ...bare] },
      rows.filter((row) => hasReceipt(row)),
    ),
    extras: {
      sheet: sheetOf(scope, classes),
      ...(ending && { closing: ending.closing }),
      ...(books.length > 0 && { books }),
      ...payerExtras(payer),
    },
  };
}

/** Why the sheet cannot be saved yet, besides what its lines lack. */
export type Blocked =
  | "monthly"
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
export function blockedBy(state: SheetState): Blocked | null {
  const { start, end } = enrollmentFrom(state, undefined);
  const { going, today, classes } = state;
  const room = going?.room;
  if (end < start) return "period";
  if (state.previous === "end" && room && (room.same || !("classId" in room.target)))
    return "class-planned";
  if (state.known) {
    if (classes.some((stay) => stayOutside(stay, { start, end }))) return "class-outside";
  } else if (!room?.same) {
    const chosen = classes.filter(({ classId }) => classId !== "");
    if (chosen.some((stay) => stayOutside(stay, { start, end }))) return "class-outside";
    if (room && moves(state) && chosen.some(({ from }) => from < today)) return "class-past";
    if (chosen.length > 1 && chosen.some(({ from }) => from > today)) return "class-later";
  }
  if (lacksStage(state)) return "stage";
  if (state.agreed && !isFree(state) && tuitionIn(state.rows).length === 0)
    return "no-installments";
  if (state.agreed && !state.monthly) return isFree(state) ? "free-monthly" : "monthly";
  if (state.agreed && !isFree(state) && discountOver(state)) return "discount";
  if (state.rows.some(({ receipts }) => receipts.some(({ on }) => on > today)))
    return "received-later";
  return null;
}
/** Who pays is asked once something is charged and nobody on record would pay it. */
export const chargesSomeone = (state: SheetState): boolean =>
  state.agreed || state.rows.some(({ id }) => !(id in state.gifts));
