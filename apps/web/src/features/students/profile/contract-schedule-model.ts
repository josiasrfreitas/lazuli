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
  endsOn: string | null;
};

const MONTHS_PER_YEAR = 12;
const YEAR_END = 4;
const MONTH_START = 5;
const MONTH_END = 7;
const DAY_START = 8;

/** Payments and waivers are facts: those installments may change date, never amount or existence. */
export function isDateOnly(row: ScheduleRow): boolean {
  return row.waived || row.paidCents > 0 || row.openPrincipalCents === 0;
}

function isOpen({ before }: ScheduleLine): boolean {
  return !before || (!before.waived && before.openPrincipalCents > 0);
}

export function startSchedule(rows: readonly ScheduleRow[]): ScheduleLine[] {
  return inOrder(
    rows.map((row) => ({
      key: row.installmentId,
      before: row,
      dueDate: row.dueDate,
      cents: isDateOnly(row) ? row.amountCents : row.openPrincipalCents,
    })),
  );
}

export function inOrder(lines: readonly ScheduleLine[]): ScheduleLine[] {
  return lines.toSorted((left, right) => left.dueDate.localeCompare(right.dueDate));
}

function day(iso: string): number {
  return Number(iso.slice(DAY_START));
}
export function monthsBetween(from: string, to: string): number {
  const months = (iso: string): number =>
    Number(iso.slice(0, YEAR_END)) * MONTHS_PER_YEAR + Number(iso.slice(MONTH_START, MONTH_END));
  return months(to) - months(from);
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

/** The changed installment and, unless only it moves, the open ones after it. */
function movers(
  lines: readonly ScheduleLine[],
  { key, onlyThis = false }: { key: string; onlyThis?: boolean },
): ScheduleLine[] {
  const changed = lines.find((line) => line.key === key);
  if (!changed || onlyThis) return changed ? [changed] : [];
  return [
    changed,
    ...lines.filter((line) => line.key !== key && isOpen(line) && line.dueDate >= changed.dueDate),
  ];
}

/**
 * A due date changes and the open installments after it keep their distance in months. A new day
 * of the month goes to all of them. Paid and waived ones never follow.
 */
export function moveDue(
  lines: readonly ScheduleLine[],
  move: { key: string; dueDate: string; onlyThis?: boolean },
): ScheduleLine[] {
  const moved = movers(lines, move);
  const [changed] = moved;
  if (!changed) return [...lines];
  const months = monthsBetween(changed.dueDate, move.dueDate);
  const longest = Math.max(...moved.map((line) => day(line.dueDate)));
  // 31/01 to 28/02 is the same day of the month too, as far as February goes.
  const kept = isMonthEnd(changed.dueDate) ? longest : day(changed.dueDate);
  const sameDay = move.dueDate === dateAt(changed.dueDate, { months, onDay: kept });
  const keys = new Set(moved.map((line) => line.key));
  return lines.map((line) => {
    if (line.key === move.key) return { ...line, dueDate: move.dueDate };
    if (!keys.has(line.key)) return line;
    // 28/02 in a series of day 31 goes back to 31 in the next month.
    const own = isMonthEnd(line.dueDate) ? longest : day(line.dueDate);
    const onDay = sameDay ? own : day(move.dueDate);
    return { ...line, dueDate: dateAt(line.dueDate, { months, onDay }) };
  });
}

/** Everything still open goes one month ahead. */
export function postponeOpen(lines: readonly ScheduleLine[]): ScheduleLine[] {
  const first = inOrder(lines).find((line) => isOpen(line));
  if (!first) return [...lines];
  const dueDate = dateAt(first.dueDate, { months: 1, onDay: day(first.dueDate) });
  return moveDue(lines, { key: first.key, dueDate });
}

let added = 0;
/** One more installment, a month after the last one and with its amount. */
export function addLine(lines: readonly ScheduleLine[], today: string): ScheduleLine[] {
  const last = inOrder(lines).at(-1);
  added += 1;
  return [
    ...lines,
    {
      key: `new-${added}`,
      before: null,
      dueDate: last ? dateAt(last.dueDate, { months: 1, onDay: day(last.dueDate) }) : today,
      cents: last?.before?.amountCents ?? last?.cents ?? null,
    },
  ];
}

function lastDue(dates: readonly string[]): string {
  return dates.toSorted((left, right) => left.localeCompare(right)).at(-1) ?? "";
}

/** The term follows the last installment when it goes later; it never shrinks on its own. */
export function resultingEnd(
  lines: readonly ScheduleLine[],
  { rows, endsOn }: Pick<ScheduleSource, "rows" | "endsOn">,
): string | null {
  if (!endsOn) return null;
  const before = lastDue(rows.map((row) => row.dueDate));
  const after = lastDue(lines.map((line) => line.dueDate));
  if (!before || after <= before) return endsOn;
  const shifted = dateAt(endsOn, { months: monthsBetween(before, after), onDay: day(endsOn) });
  return [endsOn, shifted, after].toSorted((left, right) => left.localeCompare(right)).at(-1)!;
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

/** "6 parcelas passam para o mês seguinte; o contrato vai até 05/02/2027." Empty without changes. */
export function scheduleSummary(
  lines: readonly ScheduleLine[],
  source: ScheduleSource,
  endsOn: string | null = resultingEnd(lines, source),
): string {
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

/** What the server is asked to do. New lines need an amount; the form checks it first. */
export function scheduleInput(
  lines: readonly ScheduleLine[],
  source: ScheduleSource,
  endsOn: string | null = resultingEnd(lines, source),
): RestructureInput {
  const operations: Operation[] = lines.flatMap((line): Operation[] => {
    const { before, dueDate, cents } = line;
    if (!before)
      return source.orderId && cents
        ? [{ type: "ADD", orderId: source.orderId, dueDate, amountCents: cents }]
        : [];
    const amountCents = amountChange(line);
    if (dueDate === before.dueDate && amountCents === null) return [];
    return [
      {
        type: "MOVE",
        installmentId: before.installmentId,
        ...(dueDate !== before.dueDate && { dueDate }),
        ...(amountCents !== null && { amountCents }),
      },
    ];
  });
  const { removed } = changes(lines, source);
  for (const { installmentId } of removed) operations.push({ type: "REMOVE", installmentId });
  return {
    operations,
    ...(endsOn && endsOn !== source.endsOn && { extendEndsOn: endsOn }),
  };
}

/** What stays owed or paid in tuition, before and after the draft. */
export function scheduleTotal(
  lines: readonly ScheduleLine[],
  { rows }: Pick<ScheduleSource, "rows">,
): { beforeCents: number; afterCents: number } {
  const afterCents = lines.reduce((sum, line) => {
    if (!line.before) return sum + (line.cents ?? 0);
    const change = amountChange(line);
    return (
      sum +
      line.before.amountCents +
      (change === null ? 0 : change - line.before.openPrincipalCents)
    );
  }, 0);
  return { beforeCents: rows.reduce((sum, row) => sum + row.amountCents, 0), afterCents };
}
