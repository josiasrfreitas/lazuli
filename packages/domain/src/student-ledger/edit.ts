import { accountOf, type Account } from "./account.js";
import {
  chargesOwed,
  forgiveCharges,
  hasReceipt,
  isPaid,
  isPartial,
  openTuition,
  takesMoney,
  tuitionOf,
} from "./charges.js";
import { resettleCredits, withoutCreditsFrom } from "./credits.js";
import { recharged, withSurplus } from "./recharge.js";
import { asMoreTime, askedCharges, withDue } from "./redate.js";
import { dayOfDue, postpone, withDays, withEndMoved, type Postponed } from "./schedule.js";
import { addMonths } from "./dates.js";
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
type Sides<T> = { before: T; after: T };
/** Charges with money in, also given back, that cost another thing now, each as it was. */
function repriced({ before, after }: Sides<LedgerFacts>): { was: Charge; row: Charge }[] {
  const known = new Map(before.charges.map((row) => [row.id, row]));
  return after.charges.flatMap((row) => {
    const was = known.get(row.id);
    return was && hasReceipt(row) && costsOther(was, row) ? [{ was, row }] : [];
  });
}
const isWorthLess = (was: Charge, row: Charge): boolean =>
  row.cents < was.cents || row.own.discount !== was.own.discount;

/** What a change of date, amount or terms costs, over everything that already came in. */
function workedOut<T extends LedgerFacts>(sides: Sides<T>, clock: Clock): Worked<T> {
  const { before, after } = sides;
  const { today, reading = "more" } = clock;
  const asked = askedCharges({ before, after }, today);
  const given = new Set(reading === "more" ? asked.map(({ id }) => id) : []);
  let next: T = { ...after, timelines: after.timelines ?? before.timelines };
  if (given.size > 0) next = asMoreTime({ before, after: next }, today);
  let total = 0;
  for (const { was, row } of repriced(sides)) {
    if (!given.has(row.id) && takesMoney(accountOf(before, was))) {
      const again = recharged(next, { id: row.id, isRedated: was.due !== row.due });
      next = again.ledger;
      total += again.surplus;
    }
    if (!isWorthLess(was, row)) continue;
    const { ledger, surplus } = withSurplus(next, row.id);
    next = ledger;
    total += surplus;
  }
  return { ledger: next, asked, surplus: total };
}

export type ChargeFields = Partial<
  Pick<
    Charge,
    "cents" | "due" | "ofDay" | "kind" | "description" | "enrollmentId" | "own" | "discountTitle"
  >
>;
export type Edited<T> = Worked<T> & {
  /** The new dates and period, when a date changed; null for anything but a tuition. */
  moved: Postponed<T> | null;
  /** How many charges changed, counting this one. */
  count: number;
};
/**
 * One charge changes, alone or with the unpaid tuitions after it: their dates keep the distance and
 * their amount becomes the same. Everything else changes only on this one. Only with them does the
 * period follow: one alone never changes the end of the enrollment.
 */
export function editCharge<T extends LedgerFacts>(
  ledger: T,
  input: Clock & { id: string; fields: ChargeFields; reach?: "one" | "next" | undefined },
): Edited<T> {
  const { id, fields, reach = "one" } = input;
  const charge = ledger.charges.find((row) => row.id === id);
  if (!charge) return { ledger, asked: [], surplus: 0, moved: null, count: 0 };
  const { due, cents, ofDay, ...rest } = { due: charge.due, cents: charge.cents, ...fields };
  const wide = reach === "next";
  const moved = due === charge.due ? null : postpone(ledger, { id, due, onlyThis: !wide });
  const priced = wide && cents !== charge.cents ? followersOf(ledger, charge) : [];
  const pricedIds = new Set(priced.map((row) => row.id));
  const base = moved ?? { ledger, count: 1 };
  const charges = base.ledger.charges.map((row) => {
    if (row.id === id) return { ...withDue(ledger, { charge: row, due }), ...rest, cents };
    return pricedIds.has(row.id) ? { ...row, cents } : row;
  });
  const days = new Map(ofDay === undefined || due === charge.due ? [] : [[id, ofDay]]);
  const after = withDays({ ...base.ledger, charges }, days);
  return {
    ...workedOut({ before: ledger, after }, input),
    moved,
    count: Math.max(base.count, priced.length + 1),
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
/** Why a charge stays as it is: what is on it, or that there is nothing to do. */
export type KeptWhy = "paid" | "partial" | "agreed" | "canceled" | "nothing";
export type Kept = { charge: Charge; why: KeptWhy };
export type EditedMany<T> = Worked<T> & {
  /** Chosen, but this does not apply to them: they stay exactly as they are. */
  kept: Kept[];
};

/** Whether the deed means something for a charge in this state. */
function reaches(account: Account, { deed, today }: Deed): boolean {
  const { charge } = account;
  if (deed.do === "remove") return true;
  if (deed.do === "reactivate") return charge.canceled;
  if (charge.canceled) return false;
  if (deed.do === "cancel") return !isPaid(charge);
  if (deed.do === "forgive") return chargesOwed(account, today) > 0;
  // What is settled keeps the date, the amount and the terms it was settled with.
  return takesMoney(account) && !(deed.do === "months" && charge.extended);
}
type Deed = { deed: ManyDeed; today: string };

function keptBecause(account: Account, deed: ManyDeed["do"]): Kept {
  const { charge } = account;
  const why = (): KeptWhy => {
    if (deed === "forgive" || deed === "reactivate") return "nothing";
    if (charge.canceled) return "canceled";
    if (isPartial(account)) return "partial";
    return deed === "months" && charge.extended ? "agreed" : "paid";
  };
  return { charge, why: why() };
}

function withDeed(
  ledger: LedgerFacts,
  { charge, deed }: { charge: Charge; deed: ManyDeed },
): Charge {
  switch (deed.do) {
    case "cents": {
      return { ...charge, cents: deed.cents };
    }
    case "months": {
      const day = dayOfDue(ledger.charges, charge);
      return withDue(ledger, { charge, due: addMonths(charge.due, { months: deed.months, day }) });
    }
    case "due": {
      return withDue(ledger, { charge, due: deed.due });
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
  { before, after }: Sides<T>,
  { rows, deed }: { rows: Charge[]; deed: ManyDeed },
): T {
  if (deed.do !== "remove" && deed.do !== "cancel") return after;
  let next = after;
  for (const id of new Set(rows.map(({ enrollmentId }) => enrollmentId)))
    if (id) next = resettleCredits({ before, after: next }, id).ledger;
  if (deed.do === "remove") for (const { id } of rows) next = withoutCreditsFrom(next, id);
  return next;
}

/** Several of an enrollment up to its last open one, which is what makes its period follow. */
function takesTheRest(
  { charges }: LedgerFacts,
  { id, reached }: { id: string | null; reached: ReadonlySet<string> },
): boolean {
  if (id === null) return false;
  const open = openTuition(charges, id).filter(({ extended }) => !extended);
  const first = open.findIndex((row) => reached.has(row.id));
  return (
    open.length - first > 1 && open.slice(Math.max(0, first)).every((row) => reached.has(row.id))
  );
}

/**
 * The same change on every chosen charge, one or several. Undone and redone as one. The whole sale
 * of a book is its installments chosen together (`details.sales`).
 */
export function editMany<T extends LedgerFacts>(
  ledger: T,
  input: Clock & { ids: readonly string[]; deed: ManyDeed; isWhole?: true },
): EditedMany<T> {
  const { ids, deed, today, isWhole = false } = input;
  const chosen = new Set(ids);
  const picked = ledger.charges.filter(({ id }) => chosen.has(id));
  const rows = picked.filter((row) => reaches(accountOf(ledger, row), { deed, today }));
  const reached = new Set(rows.map(({ id }) => id));
  const kept = picked
    .filter(({ id }) => !reached.has(id))
    .map((row) => keptBecause(accountOf(ledger, row), deed.do));
  let next = ledger;
  if (deed.do === "forgive") {
    for (const row of rows) next = forgiveCharges(next, { charge: row, today });
    return { ledger: next, asked: [], surplus: 0, kept };
  }
  const charges = ledger.charges
    .filter(({ id }) => deed.do !== "remove" || !reached.has(id))
    .map((row) => (reached.has(row.id) ? withDeed(ledger, { charge: row, deed }) : row));
  next = withCreditsMoved({ before: ledger, after: { ...ledger, charges } }, { rows, deed });
  if (deed.do === "months")
    next = withDays(next, new Map(rows.map((row) => [row.id, dayOfDue(ledger.charges, row)])));
  if (deed.do === "months" || deed.do === "due")
    for (const id of new Set(rows.map(({ enrollmentId }) => enrollmentId)))
      if (isWhole || takesTheRest(ledger, { id, reached }))
        next = withEndMoved({ before: ledger, after: next }, id);
  return { ...workedOut({ before: ledger, after: next }, input), kept };
}

/** The open tuition that goes back or ahead together, and the one that stays, with the reason. */
export function movableTuition(
  ledger: LedgerFacts,
  enrollmentId: string,
): { rows: Charge[]; kept: Kept[] } {
  const owed = tuitionOf(ledger.charges, enrollmentId).filter((row) =>
    takesMoney(accountOf(ledger, row)),
  );
  const stays = (row: Charge): boolean => isPaid(row) || Boolean(row.extended);
  return {
    rows: owed.filter((row) => !stays(row)),
    kept: owed
      .filter((row) => stays(row))
      .map((charge) => ({ charge, why: isPaid(charge) ? "partial" : "agreed" })),
  };
}

/**
 * Every open tuition of an enrollment some months later, or earlier with a negative number, and the
 * end of the period with them. One paid in part or with a date agreed on its own stays, and is in
 * `kept`. Null when there is none to move.
 */
export function shiftTuition<T extends LedgerFacts>(
  ledger: T,
  input: Clock & { enrollmentId: string; months: number },
): (Edited<T> & Pick<EditedMany<T>, "kept">) | null {
  const { enrollmentId, months, ...clock } = input;
  const { rows, kept } = movableTuition(ledger, enrollmentId);
  const [first] = rows;
  const before = ledger.enrollments.find(({ id }) => id === enrollmentId);
  if (!first || !before || months === 0) return null;
  const ids = rows.map(({ id }) => id);
  const deed = { do: "months", months } as const;
  const { kept: _none, ...edited } = editMany(ledger, { ...clock, ids, deed, isWhole: true });
  const count = rows.length;
  const end = edited.ledger.enrollments.find(({ id }) => id === enrollmentId)?.end ?? before.end;
  const to = edited.ledger.charges.find(({ id }) => id === first.id)?.due ?? first.due;
  const moved = { ledger: edited.ledger, count, from: first.due, to, end };
  return { ...edited, count, kept, moved: { ...moved, endMoved: end !== before.end } };
}
