import type { RouterOutputs } from "@lazuli/api";
import { addCalendarMonths } from "@lazuli/domain";
import type { ContractRestructurePreview } from "@lazuli/validators";
import { formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";

/** Open principal and charges come apart from the server, so the screen and the preview agree. */
export type ScheduleRow = RouterOutputs["finance"]["contractRestructureSchedule"]["rows"][number];
export type RestructureInput = Omit<ContractRestructurePreview, "contractId">;
type Operation = RestructureInput["operations"][number];

/** One installment as it will be. `before` is what the contract has today; null when it is new. */
export type ScheduleLine = {
  key: string;
  before: ScheduleRow | null;
  dueDate: string;
  cents: number | null;
};
export type ScheduleSource = {
  rows: readonly ScheduleRow[];
  orderId: string | null;
  /** The agreed day of the month, which a short month hides but never replaces. */
  dueDay: number | null;
  endsOn: string | null;
  /** Taken off every installment on any day; the monthly amount of the contract is before it. */
  fixedDiscountCents: number;
  /** Priced by its total: the amounts are in the installments, and the terms in reais of each. */
  byTotal?: true | undefined;
};
type Agreed = Pick<ScheduleSource, "dueDay">;

const MONTHS_PER_YEAR = 12;
const YEAR_END = 4;
const MONTH_START = 5;
const MONTH_END = 7;
const DAY_START = 8;
const MOST_MONTHS = 60;

/** Payments and waivers are facts: those installments may change date, never amount or existence. */
export function isDateOnly(row: ScheduleRow): boolean {
  return row.waived || row.paidCents > 0 || row.openPrincipalCents === 0;
}

/** Without an amount, except where it is a fact: a discount of all of it leaves zero to pay. */
export const lacksAmount = ({ before, cents }: ScheduleLine): boolean =>
  !cents && !(before && isDateOnly(before));

function isOpen({ before }: ScheduleLine): boolean {
  return !before || (!before.waived && before.openPrincipalCents > 0);
}

export function startSchedule(rows: readonly ScheduleRow[]): ScheduleLine[] {
  return inOrder(
    rows.map((row) => ({
      key: row.installmentId,
      before: row,
      dueDate: row.dueDate,
      cents: isDateOnly(row) ? row.nominalCents : row.openPrincipalCents,
    })),
  );
}

export function inOrder(lines: readonly ScheduleLine[]): ScheduleLine[] {
  return lines.toSorted((left, right) => left.dueDate.localeCompare(right.dueDate));
}

function day(iso: string): number {
  return Number(iso.slice(DAY_START));
}
const monthsOf = (iso: string): number =>
  Number(iso.slice(0, YEAR_END)) * MONTHS_PER_YEAR + Number(iso.slice(MONTH_START, MONTH_END));
export function monthsBetween(from: string, to: string): number {
  return monthsOf(to) - monthsOf(from);
}
/** The same day in another month; 31 becomes the last day of a shorter one. */
function dateAt(iso: string, { months, onDay }: { months: number; onDay: number }): string {
  const first = addCalendarMonths(`${iso.slice(0, MONTH_END)}-01`, months);
  const last = day(addCalendarMonths(`${first.slice(0, MONTH_END)}-31`, 0));
  return `${first.slice(0, MONTH_END)}-${String(Math.min(onDay, last)).padStart(2, "0")}`;
}
function isMonthEnd(iso: string): boolean {
  return dateAt(iso, { months: 0, onDay: 31 }) === iso;
}

/** 28/02 in a series of day 31 goes back to 31 in the next month. */
function agreedDay(iso: string, { dueDay }: Agreed): number {
  return isMonthEnd(iso) && dueDay && dueDay > day(iso) ? dueDay : day(iso);
}
type Place = { dueDate: string; sequenceNumber: number };
/** In the order staff read the schedule; the server shifts the same stretch. */
function follows(row: Place, first: Place): boolean {
  return (
    row.dueDate > first.dueDate ||
    (row.dueDate === first.dueDate && row.sequenceNumber >= first.sequenceNumber)
  );
}
function placeOf({ dueDate, before }: ScheduleLine): Place {
  return { dueDate, sequenceNumber: before?.sequenceNumber ?? Number.MAX_SAFE_INTEGER };
}

/**
 * A due date changes and the installments after it keep their distance in months. A new day of
 * the month goes to all of them. Those with a payment or a negotiation stay where they are.
 */
export function moveDue(
  lines: readonly ScheduleLine[],
  move: Agreed & { key: string; dueDate: string; onlyThis?: boolean },
): ScheduleLine[] {
  const changed = lines.find((line) => line.key === move.key);
  if (!changed) return [...lines];
  const months = monthsBetween(changed.dueDate, move.dueDate);
  const onDay = agreedDay(changed.dueDate, move);
  const sameDay = move.dueDate === dateAt(changed.dueDate, { months, onDay });
  return lines.map((line) => {
    if (line.key === move.key) return { ...line, dueDate: move.dueDate };
    if (move.onlyThis || line.before?.kept || !follows(placeOf(line), placeOf(changed)))
      return line;
    const own = sameDay ? agreedDay(line.dueDate, move) : day(move.dueDate);
    return { ...line, dueDate: dateAt(line.dueDate, { months, onDay: own }) };
  });
}

/** Everything still open goes one month ahead. */
export function postponeOpen(lines: readonly ScheduleLine[], agreed: Agreed): ScheduleLine[] {
  const first = inOrder(lines).find((line) => isOpen(line) && !line.before?.kept);
  if (!first) return [...lines];
  const onDay = agreedDay(first.dueDate, agreed);
  const dueDate = dateAt(first.dueDate, { months: 1, onDay });
  return moveDue(lines, { key: first.key, dueDate, dueDay: agreed.dueDay });
}

let added = 0;
/** One more installment, a month after the last one and with its amount before any discount. */
export function addLine(lines: readonly ScheduleLine[], today: string): ScheduleLine[] {
  const last = inOrder(lines).at(-1);
  added += 1;
  return [
    ...lines,
    {
      key: `new-${added}`,
      before: null,
      dueDate: last ? dateAt(last.dueDate, { months: 1, onDay: day(last.dueDate) }) : today,
      cents: last?.cents ?? null,
    },
  ];
}

/** Installments a remake replaces: still owed, and free of payments and negotiations. */
export function remakable(lines: readonly ScheduleLine[]): ScheduleLine[] {
  return inOrder(lines).filter((line) => isOpen(line) && !line.before?.kept);
}

/**
 * What is still open laid out again: how many, from when and for how much. Existing installments
 * are reused in order, so each keeps its history; what was paid or negotiated stays.
 */
export function remakeOpen(
  lines: readonly ScheduleLine[],
  plan: { firstDue: string; count: number; cents: number },
): ScheduleLine[] {
  const open = remakable(lines);
  const replaced = new Set(open.map((line) => line.key));
  const remade = Array.from({ length: plan.count }, (_line, index): ScheduleLine => {
    const dueDate = dateAt(plan.firstDue, { months: index, onDay: day(plan.firstDue) });
    const reused = open[index];
    if (reused) return { ...reused, dueDate, cents: plan.cents };
    added += 1;
    return { key: `new-${added}`, before: null, dueDate, cents: plan.cents };
  });
  return [...lines.filter((line) => !replaced.has(line.key)), ...remade];
}

function lastDue(dates: readonly string[]): string {
  return dates.toSorted((left, right) => left.localeCompare(right)).at(-1) ?? "";
}

/** The term reaches the last due date when that one goes later; it never shrinks on its own. */
export function resultingEnd(
  lines: readonly ScheduleLine[],
  { rows, endsOn }: Pick<ScheduleSource, "rows" | "endsOn">,
): string | null {
  if (!endsOn) return null;
  const before = lastDue(rows.map((row) => row.dueDate));
  const after = lastDue(lines.map((line) => line.dueDate));
  return before && after > before ? lastDue([endsOn, after]) : endsOn;
}

type Changes = {
  dates: { before: ScheduleRow; line: ScheduleLine }[];
  amounts: number;
  added: ScheduleLine[];
  removed: ScheduleRow[];
};

function changes(lines: readonly ScheduleLine[], { rows }: ScheduleSource): Changes {
  const kept = new Set(lines.map((line) => line.key));
  const existing = lines.flatMap((line) => (line.before ? [{ before: line.before, line }] : []));
  return {
    dates: existing.filter(({ before, line }) => before.dueDate !== line.dueDate),
    amounts: existing.filter(({ line }) => amountChange(line) !== null).length,
    added: lines.filter((line) => !line.before),
    removed: rows.filter((row) => !kept.has(row.installmentId)),
  };
}

function amountChange({ before, cents }: ScheduleLine): number | null {
  if (!before || isDateOnly(before) || cents === null) return null;
  return cents === before.openPrincipalCents ? null : cents;
}

function counted(count: number, [one, many]: readonly [string, string]): string {
  return count === 1 ? one : formatMessage(many, count);
}

function movedText(dates: Changes["dates"]): string {
  const [first] = dates;
  if (!first) return "";
  const distance = (row: Changes["dates"][number]): number =>
    monthsBetween(row.before.dueDate, row.line.dueDate);
  const months = distance(first);
  const count = dates.length;
  if (count === 1)
    return formatMessage(
      copyPt.formatScheduleOneMoves,
      date(first.before.dueDate),
      date(first.line.dueDate),
    );
  if (dates.some((row) => distance(row) !== months))
    return formatMessage(copyPt.formatScheduleManyMove, count);
  if (months === 0)
    return formatMessage(copyPt.formatScheduleManyDay, count, day(first.line.dueDate));
  if (months === 1) return formatMessage(copyPt.formatScheduleManyNextMonth, count);
  return formatMessage(
    months > 0 ? copyPt.formatScheduleManyLater : copyPt.formatScheduleManyEarlier,
    count,
    counted(Math.abs(months), [copyPt.scheduleOneMonth, copyPt.blocksMonths]),
  );
}

/** With the end somebody chose; without one, the end the dates give. */
type Ending = ScheduleSource & { newEnd?: string | null };
/** "6 parcelas passam para o mês seguinte; o contrato vai até 05/02/2027." Empty without changes. */
export function scheduleSummary(lines: readonly ScheduleLine[], source: Ending): string {
  const { newEnd: endsOn = resultingEnd(lines, source) } = source;
  const { dates, amounts, added: extra, removed } = changes(lines, source);
  const parts = [
    movedText(dates),
    amounts > 0 && counted(amounts, [copyPt.scheduleOneAmount, copyPt.formatScheduleAmounts]),
    extra.length > 0 &&
      counted(extra.length, [copyPt.scheduleOneAdded, copyPt.formatScheduleAdded]),
    removed.length > 0 &&
      counted(removed.length, [copyPt.scheduleOneRemoved, copyPt.formatScheduleRemoved]),
  ].filter(Boolean);
  if (endsOn && endsOn !== source.endsOn)
    parts.push(formatMessage(copyPt.formatScheduleEndsOn, date(endsOn)));
  else if (endsOn && dates.length > 0)
    parts.push(formatMessage(copyPt.formatScheduleKeepsEnd, date(endsOn)));
  return parts.length === 0 ? "" : `${parts.join("; ")}.`;
}

type Shift = {
  operation: Extract<Operation, { type: "SHIFT" }>;
  lastDueDate: string;
  /** Later installments with a payment or a negotiation, which stay where they are. */
  kept: ScheduleRow[];
};

const shiftOf = (
  installmentId: string,
  { months, dueDay }: { months: number; dueDay: number | undefined },
): Shift["operation"] => ({
  type: "SHIFT",
  installmentId,
  ...(months !== 0 && { months }),
  ...(dueDay && { dueDay }),
});

/**
 * The draft read as one move of a whole sequence. Asked that way, the server keeps the agreed day
 * and duration. Null when the dates do not follow each other, or amounts change along with them.
 */
export function scheduleShift(
  lines: readonly ScheduleLine[],
  source: ScheduleSource,
): Shift | null {
  const { dates } = changes(lines, source);
  const first = dates.find(({ before }) => dates.every((row) => follows(row.before, before)));
  if (!first || first.before.kept) return null;
  const after = source.rows.filter((row) => follows(row, first.before));
  const moving = after.filter((row) => !row.kept);
  const { dueDate: from, installmentId } = first.before;
  const months = monthsBetween(from, first.line.dueDate);
  const sameDay = first.line.dueDate === dateAt(from, { months, onDay: agreedDay(from, source) });
  const dueDay = sameDay ? undefined : day(first.line.dueDate);
  if (Math.abs(months) > MOST_MONTHS || dates.length !== moving.length) return null;
  // One installment on another day is an exception, not a new day for the contract.
  if (moving.length === 1 && dueDay) return null;
  const follow = moving.every((row) => {
    const line = lines.find((item) => item.key === row.installmentId);
    const onDay = dueDay ?? agreedDay(row.dueDate, source);
    return (
      line && amountChange(line) === null && line.dueDate === dateAt(row.dueDate, { months, onDay })
    );
  });
  if (!follow) return null;
  return {
    operation: shiftOf(installmentId, { months, dueDay }),
    lastDueDate: lastDue(dates.map(({ line }) => line.dueDate)),
    kept: after.filter((row) => row.kept),
  };
}

function additionOf({ dueDate, cents }: ScheduleLine, { orderId }: ScheduleSource): Operation[] {
  return orderId && cents ? [{ type: "ADD", orderId, dueDate, amountCents: cents }] : [];
}

/** What the server is asked to do. New lines need an amount; the form checks it first. */
export function scheduleInput(lines: readonly ScheduleLine[], source: Ending): RestructureInput {
  const { newEnd: endsOn = resultingEnd(lines, source) } = source;
  const shift = scheduleShift(lines, source);
  const operations: Operation[] = shift ? [shift.operation] : [];
  const edits = lines.flatMap((line): Operation[] => {
    const { before, dueDate } = line;
    if (!before) return additionOf(line, source);
    const amountCents = amountChange(line);
    const moves = !shift && dueDate !== before.dueDate;
    if (!moves && amountCents === null) return [];
    return [
      {
        type: "MOVE",
        installmentId: before.installmentId,
        ...(moves && { dueDate }),
        ...(amountCents !== null && { amountCents }),
      },
    ];
  });
  operations.push(...edits);
  const { removed } = changes(lines, source);
  for (const { installmentId } of removed) operations.push({ type: "REMOVE", installmentId });
  // A shift already takes the term to its last due date.
  const reached = shift && source.endsOn && lastDue([source.endsOn, shift.lastDueDate]);
  return {
    operations,
    ...(endsOn && endsOn !== source.endsOn && endsOn !== reached && { extendEndsOn: endsOn }),
  };
}

export type ScheduleTotal = {
  /** Money received, which a discount for paying on time leaves below the agreed amounts. */
  paidCents: number;
  /** Principal still owed; charges are kept separately. */
  openBeforeCents: number;
  openAfterCents: number;
};

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
export function scheduleTotal(
  lines: readonly ScheduleLine[],
  { rows }: Pick<ScheduleSource, "rows">,
): ScheduleTotal {
  return {
    paidCents: sum(rows.map((row) => row.paidCents)),
    openBeforeCents: sum(rows.map((row) => row.openPrincipalCents)),
    openAfterCents: sum(
      lines.map((line) =>
        line.before && isDateOnly(line.before) ? line.before.openPrincipalCents : (line.cents ?? 0),
      ),
    ),
  };
}

/** Same installments, payments and term. Charges grow by the day, so they do not count. */
export function sameSchedule(left: ScheduleSource, right: ScheduleSource): boolean {
  const key = ({ rows, orderId, dueDay, endsOn }: ScheduleSource): string =>
    JSON.stringify([
      orderId,
      dueDay,
      endsOn,
      rows.map((row) => [
        row.installmentId,
        row.sequenceNumber,
        row.dueDate,
        row.nominalCents,
        row.openPrincipalCents,
        row.paidCents,
        row.waived,
        row.kept,
      ]),
    ]);
  return key(left) === key(right);
}

const isMoved = ({ dueDate, before }: ScheduleLine): boolean => dueDate !== before?.dueDate;
/**
 * The same edits over the schedule as it is now. `lost` are the numbers of installments whose
 * change no longer fits: paid meanwhile, or gone.
 */
export function rebaseSchedule(
  lines: readonly ScheduleLine[],
  { from, to }: { from: ScheduleSource; to: ScheduleSource },
): { lines: ScheduleLine[]; lost: number[] } {
  const lost: number[] = [];
  const known = new Set(from.rows.map((row) => row.installmentId));
  const kept = startSchedule(to.rows).flatMap((line): ScheduleLine[] => {
    if (!known.has(line.key)) return [line];
    const { sequenceNumber } = line.before!;
    const locked = isDateOnly(line.before!);
    const draft = lines.find((row) => row.key === line.key);
    if (!draft) {
      if (locked) lost.push(sequenceNumber);
      return locked ? [line] : [];
    }
    const cents = amountChange(draft);
    if (cents !== null && locked) lost.push(sequenceNumber);
    return [
      {
        ...line,
        ...(isMoved(draft) && { dueDate: draft.dueDate }),
        ...(cents !== null && !locked && { cents }),
      },
    ];
  });
  const current = new Set(to.rows.map((row) => row.installmentId));
  for (const line of lines) {
    const edited = isMoved(line) || amountChange(line) !== null;
    if (line.before && edited && !current.has(line.key)) lost.push(line.before.sequenceNumber);
  }
  return { lines: [...kept, ...lines.filter((line) => !line.before)], lost };
}
