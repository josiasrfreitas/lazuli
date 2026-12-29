import {
  closeEnrollment,
  isPaid,
  leavingOn,
  owedAround,
  removeEnrollment,
  statusAfterClosing,
  unpaidAround,
  type Charge,
  type ClassStay,
  type ClosingReason,
  type LedgerEnrollment,
  type LedgerFacts,
  type OpenStay,
} from "@lazuli/domain/student-ledger";
import type { LedgerClosing, StudentLedger } from "@lazuli/validators";
import copyPt from "../../../i18n/pt";
import type { Payer } from "./payer";
import type { Ledger } from "./use-ledger-saving";

export type Fate = "cancel" | "keep" | "pick";
export type CloseForm = {
  reason: ClosingReason;
  on: string;
  overdue: Fate;
  /** Of the overdue ones, when the person chooses one by one. */
  picked: string[];
  coming: Fate;
  /** Of the ones ahead, what stays when the person chooses one by one. */
  kept: string[];
  /** A book already delivered is still owed, so it is asked apart from the tuitions. */
  books: Fate;
  /** Only when the person asked for one. */
  fee: { cents: number | null; due: string | null } | null;
  /** When the single charge falls due; null keeps each one with its own date. */
  joined: string | null;
  /** What the person answered about each class; the rest follows the usual case. */
  leaves: Record<string, boolean>;
  payer: Payer | null;
};
export type Owed = { charge: Charge; cents: number };
/** A class the student is in or is set to start, and whether the enrollment ending takes it. */
export type Place = {
  stay: ClassStay;
  open: OpenStay;
  leaves: boolean;
  /** The person decides; otherwise it is only told. */
  asked: boolean;
  /** Scheduled as a move out of a class: the enrollment it belongs to, when it is another one. */
  next: { stay: ClassStay; of: LedgerEnrollment | null }[];
};

const inForce = (row: LedgerEnrollment, today: string): boolean =>
  !row.endedOn && row.end >= today && (row.agreed || row.classes.length === 0);

/** Another enrollment in force may keep the student in class, so then it is asked. */
export function placesOf(
  ledger: Ledger,
  {
    enrollment,
    form,
    today,
  }: { enrollment: LedgerEnrollment; form: Pick<CloseForm, "leaves">; today: string },
): Place[] {
  const { openStays } = ledger.details;
  const others = ledger.enrollments.filter(({ id }) => id !== enrollment.id);
  const accompanied = others.some((row) => inForce(row, today));
  const everywhere = [
    ...ledger.unlinkedClasses.map((stay) => ({ stay, of: null })),
    ...ledger.enrollments.flatMap((of) =>
      of.classes.map((stay) => ({ stay, of: of.id === enrollment.id ? null : of })),
    ),
  ];
  const placeOf = (stay: ClassStay, own: boolean): Place[] => {
    const open = openStays[stay.id];
    if (!open) return [];
    const next = everywhere.filter((row) => open.entries.includes(row.stay.id));
    // Leaving the class would undo the entry that the other enrollment counts on.
    const awaited = next.some(({ of }) => of !== null);
    const usual = !awaited && (own || !accompanied);
    return [
      {
        stay,
        open,
        next,
        leaves: form.leaves[stay.id] ?? usual,
        asked: open.scheduled || awaited || accompanied || !own,
      },
    ];
  };
  return [
    ...enrollment.classes.flatMap((stay) => placeOf(stay, true)),
    ...ledger.unlinkedClasses.flatMap((stay) => placeOf(stay, false)),
  ];
}

type Sides = { overdue: Owed[]; coming: Owed[]; books: Owed[] };
/** Everything unpaid on each side of the day, with what is really owed of each. */
export function sidesOf(ledger: Ledger, input: { enrollmentId: string; on: string }): Sides {
  const { enrollmentId, on } = input;
  const unpaid = unpaidAround(ledger.charges, { enrollmentId, on });
  const owed = owedAround(ledger, input);
  const side = (name: "overdue" | "coming"): Owed[] => {
    const known = new Set(owed[name].map(({ charge }) => charge.id));
    // Paid whole by a credit it has nothing to ask for, but it still gives the credit back.
    const covered = unpaid[name].filter(({ id }) => !known.has(id));
    return [...owed[name], ...covered.map((charge) => ({ charge, cents: 0 }))].toSorted(
      (left, right) => left.charge.due.localeCompare(right.charge.due),
    );
  };
  const coming = side("coming");
  return {
    overdue: side("overdue"),
    coming: coming.filter(({ charge }) => charge.kind !== "MATERIAL"),
    books: coming.filter(({ charge }) => charge.kind === "MATERIAL"),
  };
}

const sumOf = (rows: readonly Owed[]): number =>
  rows.reduce((total, { cents }) => total + cents, 0);
const idsOf = (rows: readonly Owed[]): string[] => rows.map(({ charge }) => charge.id);

/** From when the enrollment can end; the last possible day is today. */
export const firstDay = ({ start }: LedgerEnrollment, today: string): string =>
  start < today ? start : today;

export type Ending = {
  next: LedgerFacts;
  closing: LedgerClosing;
  sides: Sides;
  /** What the person chose to stop charging, and how much that is. */
  gone: Owed[];
  goneCents: number;
  /** What is still charged, the fee included. */
  left: number;
  owes: number;
  credit: ReturnType<typeof closeEnrollment>["credit"];
  places: Place[];
  status: StudentLedger["details"]["status"] | null;
  /** Of the enrollment, received after the last day. */
  receivedAfter: string | null;
};

const paysFee = ({ reason }: CloseForm): boolean => reason === "DROPPED" || reason === "SUSPENDED";
export const feeOf = (form: CloseForm): CloseForm["fee"] => (paysFee(form) ? form.fee : null);

/** What the person chose to stop charging, on each side of the day. */
function goneOf(sides: Sides, form: CloseForm): Owed[] {
  const dropped = (rows: Owed[], fate: Fate): Owed[] =>
    rows.filter(({ charge }) =>
      fate === "pick" ? form.picked.includes(charge.id) : fate === "cancel",
    );
  return [
    ...dropped(sides.overdue, form.overdue),
    ...(form.coming === "pick"
      ? sides.coming.filter(({ charge }) => !form.kept.includes(charge.id))
      : dropped(sides.coming, form.coming)),
    ...dropped(sides.books, form.books),
  ];
}

type Asked = Parameters<typeof closeEnrollment>[1];
/** The fee and, when they are put together, the one debt that takes its place and of what is left. */
function newDebts(
  form: CloseForm,
  { kept, newId }: { kept: Owed[]; newId: (index: number) => string },
): Required<Pick<Asked, "fee" | "joined">> & Pick<Ending, "left"> {
  const { on, joined } = form;
  const fee = feeOf(form);
  const feeCents = fee?.cents ?? 0;
  const left = kept.length + (feeCents > 0 ? 1 : 0);
  if (joined !== null && left > 1)
    return {
      left,
      fee: null,
      joined: {
        id: newId(1),
        cents: sumOf(kept) + feeCents,
        description: copyPt.ledgerLeavingDebt,
        due: joined,
        chargeIds: idsOf(kept),
      },
    };
  if (feeCents <= 0) return { left, fee: null, joined: null };
  const description = copyPt.ledgerLeavingFee;
  return {
    left,
    fee: { id: newId(0), cents: feeCents, description, due: fee?.due ?? on },
    joined: null,
  };
}

/** The classes outside any enrollment as they stay; one that only starts later is gone. */
function staysAfter(ledger: Ledger, leaving: LedgerClosing["leaving"]): ClassStay[] {
  const days = new Map(leaving.map(({ stayId, on }) => [stayId, on]));
  return ledger.unlinkedClasses.flatMap((stay) => {
    const day = days.get(stay.id);
    if (day === undefined) return [stay];
    return day === null ? [] : [{ ...stay, to: day }];
  });
}

/** What ending the enrollment that way leaves behind; nothing is saved here. */
export function endingOf(
  ledger: Ledger,
  {
    enrollment,
    form,
    today,
    newId,
  }: {
    enrollment: LedgerEnrollment;
    form: CloseForm;
    today: string;
    newId: (index: number) => string;
  },
): Ending {
  const { reason, on } = form;
  const enrollmentId = enrollment.id;
  const sides = sidesOf(ledger, { enrollmentId, on });
  const places = placesOf(ledger, { enrollment, form, today });
  const gone = goneOf(sides, form);
  const away = new Set(idsOf(gone));
  const kept = [...sides.overdue, ...sides.coming, ...sides.books].filter(
    ({ charge, cents }) => !away.has(charge.id) && cents > 0,
  );
  const { left, fee, joined } = newDebts(form, { kept, newId });
  const chosen = places.filter((place) => place.leaves).map(({ stay }) => stay.id);
  const leaving = leavingOn(ledger.details.openStays, { chosen, on });
  const closed = closeEnrollment<LedgerFacts>(ledger, {
    enrollmentId,
    on,
    overdue: idsOf(gone),
    coming: [],
    fee,
    joined,
    leaving,
  });
  const owes = owedAround(closed.ledger, { enrollmentId, on: today });
  return {
    next: closed.ledger,
    closing: { enrollmentId, reason, on, leaving },
    sides,
    gone,
    goneCents: sumOf(gone),
    left,
    owes: sumOf([...owes.overdue, ...owes.coming]),
    credit: closed.credit,
    places,
    status: statusAfterClosing(
      {
        enrollments: closed.ledger.enrollments,
        otherStays: staysAfter(ledger, leaving),
      },
      { enrollmentId, reason, status: ledger.details.status, today },
    ),
    receivedAfter:
      ledger.charges
        .filter((row) => row.enrollmentId === enrollmentId)
        .flatMap(({ receipts }) => receipts.map((receipt) => receipt.on))
        .filter((day) => day > on)
        .toSorted()
        .at(-1) ?? null,
  };
}

/** Takes a wrong record away. A class the student attended is history, so it stays. */
export function mistakeOf(
  ledger: Ledger,
  { enrollment, today }: { enrollment: LedgerEnrollment; today: string },
): {
  next: LedgerFacts;
  closing: LedgerClosing;
  unpaid: number;
  receipts: number;
  /** The classes that do not leave with it. */
  attended: ClassStay[];
  /** The attended class is all there is of this enrollment. */
  blocked: boolean;
} {
  const { openStays } = ledger.details;
  const enrollmentId = enrollment.id;
  const never = enrollment.classes.filter(({ id }) => openStays[id] && !openStays[id].attended);
  const ids = new Set(never.flatMap(({ id }) => [id, ...(openStays[id]?.entries ?? [])]));
  const leaving = [...ids].map((stayId) => ({ stayId, on: null }));
  const attended = enrollment.classes.filter(({ id }) => !ids.has(id));
  const next = removeEnrollment<LedgerFacts>(ledger, { enrollmentId, leaving });
  const own = ledger.charges.filter((row) => row.enrollmentId === enrollmentId);
  const receipts = own.filter((row) => isPaid(row)).length;
  return {
    next,
    closing: { enrollmentId, reason: "MISTAKE", on: today, leaving },
    unpaid: own.filter((row) => !isPaid(row) && !row.canceled).length,
    receipts,
    attended,
    blocked: attended.length > 0 && !enrollment.contractId && !enrollment.agreed,
  };
}
