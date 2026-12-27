import { accountOf } from "./account.js";
import {
  chargesOwed,
  forgiveCharges,
  isPaid,
  isPartial,
  openTuition,
  takesMoney,
} from "./charges.js";
import { resettleCredits, withoutCreditsFrom } from "./credits.js";
import { recharged, withSurplus } from "./recharge.js";
import { asMoreTime, askedCharges, withDue } from "./redate.js";
import {
  dayOfSequence,
  monthsAway,
  postpone,
  stretched,
  withEndMoved,
  type Postponed,
} from "./schedule.js";
import type { Charge, LedgerFacts } from "./types.js";

/** Why an overdue charge goes to a day ahead: more time was given, or the date was wrong. */
export type DateReading = "more" | "wrong";
type Clock = {
  today: string;
  /** For the charges in `asked`; without an answer, more time. */
  reading?: DateReading | undefined;
};

/** The unpaid tuitions of the same enrollment from this one on, without it. */
export function followersOf(ledger: LedgerFacts, charge: Charge): Charge[] {
  if (!charge.enrollmentId || charge.kind !== "TUITION") return [];
  return openTuition(ledger.charges, charge.enrollmentId).filter(
    (row) => row.id !== charge.id && row.due >= charge.due,
  );
}

const TERMS = ["lateFee", "interest", "punctuality", "discount"] as const;
const costsOther = (was: Charge, is: Charge): boolean =>
  was.due !== is.due ||
  was.cents !== is.cents ||
  was.enrollmentId !== is.enrollmentId ||
  TERMS.some((name) => was.own[name] !== is.own[name]);

type Worked<T> = { ledger: T; asked: Charge[]; surplus: number };
/** What a change of date, amount or terms costs, over everything that already came in. */
function workedOut<T extends LedgerFacts>(before: T, after: T, clock: Clock): Worked<T> {
  const { today, reading = "more" } = clock;
  const asked = askedCharges(before, after, today);
  const given = new Set(reading === "more" ? asked.map(({ id }) => id) : []);
  let next: T = { ...after, timelines: after.timelines ?? before.timelines };
  if (given.size > 0) next = asMoreTime(before, next, today);
  const known = new Map(before.charges.map((row) => [row.id, row]));
  let total = 0;
  for (const row of after.charges) {
    const was = known.get(row.id);
    if (!was || !isPaid(row) || !costsOther(was, row)) continue;
    if (!given.has(row.id) && isPartial(accountOf(before, was))) next = recharged(next, row.id);
    if (row.cents >= was.cents && row.own.discount === was.own.discount) continue;
    const { ledger, surplus } = withSurplus(next, row.id);
    next = ledger;
    total += surplus;
  }
  return { ledger: next, asked, surplus: total };
}

export type ChargeFields = Partial<
  Pick<Charge, "cents" | "due" | "kind" | "description" | "enrollmentId" | "own">
>;
export type Edited<T> = Worked<T> & {
  /** The new dates and period, when a date changed; null for anything but a tuition. */
  moved: Postponed<T> | null;
  /** How many charges changed, counting this one. */
  count: number;
};
/**
 * One charge changes, alone or with the unpaid tuitions after it: their dates keep the distance and
 * their amount becomes the same. Everything else changes only on this one.
 */
export function editCharge<T extends LedgerFacts>(
  ledger: T,
  input: Clock & { id: string; fields: ChargeFields; reach?: "one" | "next" | undefined },
): Edited<T> {
  const { id, fields, reach = "one" } = input;
  const charge = ledger.charges.find((row) => row.id === id);
  if (!charge) return { ledger, asked: [], surplus: 0, moved: null, count: 0 };
  const { due = charge.due, cents = charge.cents, ...rest } = fields;
  const wide = reach === "next";
  const moved = due === charge.due ? null : postpone(ledger, { id, due, onlyThis: !wide });
  const priced = new Set(
    wide && cents !== charge.cents ? followersOf(ledger, charge).map((row) => row.id) : [],
  );
  const base = moved?.ledger ?? ledger;
  const charges = base.charges.map((row) => {
    if (row.id === id) return { ...withDue(ledger, row, due), ...rest, cents };
    return priced.has(row.id) ? { ...row, cents } : row;
  });
  const { enrollmentId = charge.enrollmentId } = rest;
  const next = stretched({ ...base, charges }, enrollmentId);
  return {
    ...workedOut(ledger, next, input),
    moved,
    count: Math.max(moved?.count ?? 1, priced.size + 1),
  };
}

export type ManyDeed =
  | { do: "cents"; cents: number }
  /** Each one keeps its distance. Settled ones stay, and one whose date was agreed on its own. */
  | { do: "months"; months: number }
  /** The same new date for all of them. */
  | { do: "due"; due: string }
  /** Only the terms that are here; the others stay as they are on each one. */
  | { do: "own"; own: Charge["own"] }
  /** Late fee and interest until today; what else runs from today on stays agreed. */
  | { do: "forgive" }
  | { do: "cancel"; bookKept?: true | undefined }
  | { do: "reactivate" }
  | { do: "remove" };
export type EditedMany<T> = Worked<T> & {
  /** Chosen, but this does not apply to them: they stay exactly as they are. */
  kept: Charge[];
};

/** Whether the deed means something for a charge in this state. */
function reaches(ledger: LedgerFacts, charge: Charge, { deed, today }: Deed): boolean {
  const account = accountOf(ledger, charge);
  if (deed.do === "remove") return true;
  if (deed.do === "reactivate") return charge.canceled;
  if (charge.canceled) return false;
  if (deed.do === "cancel") return !isPaid(charge);
  if (deed.do === "forgive") return chargesOwed(account, today) > 0;
  // What is settled keeps the date, the amount and the terms it was settled with.
  return takesMoney(account) && !(deed.do === "months" && charge.extended);
}
type Deed = { deed: ManyDeed; today: string };

function withDeed(ledger: LedgerFacts, charge: Charge, deed: ManyDeed): Charge {
  switch (deed.do) {
    case "cents": {
      return { ...charge, cents: deed.cents };
    }
    case "months": {
      const day = dayOfSequence(ledger.charges, charge);
      return withDue(ledger, charge, monthsAway(charge.due, deed.months, day));
    }
    case "due": {
      return withDue(ledger, charge, deed.due);
    }
    case "own": {
      return { ...charge, own: { ...charge.own, ...deed.own } };
    }
    case "cancel": {
      const kept = deed.bookKept && charge.kind === "MATERIAL";
      return { ...charge, canceled: true, ...(kept && { bookKept: true }) };
    }
    case "reactivate": {
      const { bookKept: _bookKept, ...row } = charge;
      return { ...row, canceled: false };
    }
    default: {
      return charge;
    }
  }
}

/** Credit of charges that left goes to the next ones, and credit they gave goes with them. */
function withCreditsMoved<T extends LedgerFacts>(
  before: T,
  after: T,
  { rows, deed }: { rows: Charge[]; deed: ManyDeed },
): T {
  if (deed.do !== "remove" && deed.do !== "cancel") return after;
  let next = after;
  for (const id of new Set(rows.map(({ enrollmentId }) => enrollmentId)))
    if (id) next = resettleCredits(before, next, id).ledger;
  if (deed.do === "remove") for (const { id } of rows) next = withoutCreditsFrom(next, id);
  return next;
}

/**
 * The same change on every chosen charge, one or several. Undone and redone as one. The whole sale
 * of a book is its installments chosen together (`details.sales`).
 */
export function editMany<T extends LedgerFacts>(
  ledger: T,
  input: Clock & { ids: readonly string[]; deed: ManyDeed },
): EditedMany<T> {
  const { ids, deed, today } = input;
  const chosen = new Set(ids);
  const picked = ledger.charges.filter(({ id }) => chosen.has(id));
  const rows = picked.filter((row) => reaches(ledger, row, { deed, today }));
  const reached = new Set(rows.map(({ id }) => id));
  const kept = picked.filter(({ id }) => !reached.has(id));
  let next = ledger;
  if (deed.do === "forgive") {
    for (const row of rows) next = forgiveCharges(next, row, { today });
    return { ledger: next, asked: [], surplus: 0, kept };
  }
  const charges = ledger.charges
    .filter(({ id }) => deed.do !== "remove" || !reached.has(id))
    .map((row) => (reached.has(row.id) ? withDeed(ledger, row, deed) : row));
  next = withCreditsMoved(ledger, { ...ledger, charges }, { rows, deed });
  const dated = deed.do === "months" || deed.do === "due";
  for (const id of new Set(rows.map(({ enrollmentId }) => enrollmentId)))
    next = dated ? withEndMoved(ledger, next, id) : stretched(next, id);
  return { ...workedOut(ledger, next, input), kept };
}

/**
 * Every open tuition of an enrollment some months later, or earlier with a negative number, and the
 * end of the period with them. Null when there is none to move.
 */
export function shiftTuition<T extends LedgerFacts>(
  ledger: T,
  input: Clock & { enrollmentId: string; months: number },
): Edited<T> | null {
  const { enrollmentId, months, ...clock } = input;
  const rows = openTuition(ledger.charges, enrollmentId).filter(({ extended }) => !extended);
  const [first] = rows;
  const before = ledger.enrollments.find(({ id }) => id === enrollmentId);
  if (!first || !before || months === 0) return null;
  const ids = rows.map(({ id }) => id);
  const { kept, ...edited } = editMany(ledger, { ...clock, ids, deed: { do: "months", months } });
  const count = rows.length - kept.length;
  const end = edited.ledger.enrollments.find(({ id }) => id === enrollmentId)?.end ?? before.end;
  const to = edited.ledger.charges.find(({ id }) => id === first.id)?.due ?? first.due;
  const moved = { ledger: edited.ledger, count, from: first.due, to, end };
  return { ...edited, count, moved: { ...moved, endMoved: end !== before.end } };
}
