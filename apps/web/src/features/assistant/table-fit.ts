import type { AssistantColumn as Column, AssistantRow as Row } from "@lazuli/api";

import { formatCell, presentAll } from "./columns";

/*
 * How a table's columns share the room they have. The model says what to show, never how wide:
 * numbers, dates and states keep the size of what they say, names and texts divide the rest and
 * shorten, and only when not even that fits does the table scroll. Pure: it takes a ruler.
 */

/** Pixels a text takes, in the table's own face. */
export type Ruler = (text: string, strong?: boolean) => number;

type Flow = "kept" | "text" | "person";
export type Measured = {
  name: string;
  flow: Flow;
  /** Everything on one line. */
  full: number;
  /** The least that still reads: a broken heading, a name without its middle, a few words. */
  least: number;
};
export type Fit = {
  widths: readonly number[];
  /** The columns of people that lost the middle names, all of them alike. */
  shortened: ReadonlySet<string>;
  /** Not even the least of each fits. */
  scrolls: boolean;
};

/** Room between a cell's text and its edges, both sides. The same as in the CSS. */
export const CELL_PADDING = 20;
/** The sort arrows and the gap before them. */
const SORT_ROOM = 20;
/** Rounding and hinting never cost a letter. */
const SAFETY = 2;
const BAR_ROOM = 96;
const BAR_LEAST = 48;
const TEXT_LEAST = 84;
const NAME_LEAST = 190;
/** Once the table scrolls anyway, texts get a comfortable measure back. */
const TEXT_SCROLLING = 176;
/** The first column stays put while the others scroll: it leaves them most of the room. */
const PINNED_SHARE = 0.42;
const PINNED_LEAST = 112;

/** Columns that name a person, in the words the school's lists use. */
const PERSON =
  /^(?:r\d+_)?(?:aluno|responsavel|professor|docente|pagador|colaborador|interessado|titular|pessoa|nome)$/u;

export function isPerson(column: Column): boolean {
  return column.type === "text" && PERSON.test(column.name);
}

function textOf(row: Row, column: Column): string {
  return formatCell(row[column.name], column);
}

/** A state is a code with words of its own; a text that merely may carry codes is not one. */
function isState(column: Column, rows: readonly Row[]): boolean {
  const { values } = column;
  if (!values) return false;
  const told = rows.map((row) => row[column.name]).filter((value) => value !== null);
  return (
    told.length > 0 &&
    told.every((value) => typeof value === "string" && Object.hasOwn(values, value))
  );
}

function flowOf(column: Column, rows: readonly Row[]): Flow {
  if (isPerson(column)) return "person";
  const dated = column.unit === "month" || column.name === "mes";
  return column.type !== "text" || dated || isState(column, rows) ? "kept" : "text";
}

export type Name = { first: string; middle: string; last: string };

/** A name parted at what can go first. Null when there is nothing in the middle to lose. */
export function partedName(name: string): Name | null {
  const words = name.trim().split(/\s+/u);
  const first = words.at(0);
  const last = words.at(-1);
  if (words.length <= 2 || !first || !last) return null;
  return { first, middle: words.slice(1, -1).join(" "), last };
}

export function shortName(name: string): string {
  const parted = partedName(name);
  return parted ? `${parted.first} ${parted.last}` : name.trim();
}

/** Names that would read the same as another person's once shortened: these stay whole. */
export function ambiguousNames(names: Iterable<string>): ReadonlySet<string> {
  const people = new Map<string, Set<string>>();
  for (const name of names) {
    const key = shortName(name).toLocaleLowerCase("pt-BR");
    people.set(key, (people.get(key) ?? new Set()).add(name));
  }
  return new Set([...people.values()].filter((same) => same.size > 1).flatMap((same) => [...same]));
}

/** Every person the table names, whatever the column. */
export function ambiguousIn(columns: readonly Column[], rows: readonly Row[]): ReadonlySet<string> {
  const people = columns.filter((column) => isPerson(column));
  return ambiguousNames(rows.flatMap((row) => people.map((column) => textOf(row, column))));
}

function widest(texts: readonly string[], ruler: (text: string) => number): number {
  let most = 0;
  for (const text of texts) most = Math.max(most, ruler(text));
  return most;
}

/** A heading may break once, between two words, before anything else gives way. */
function brokenHeading(label: string, ruler: Ruler): number {
  const words = label.split(" ");
  const breaks = words
    .slice(1)
    .map((_word, index) =>
      Math.max(ruler(words.slice(0, index + 1).join(" ")), ruler(words.slice(index + 1).join(" "))),
    );
  return Math.min(ruler(label), ...breaks);
}

export type TableShape = {
  columns: readonly Column[];
  rows: readonly Row[];
  bars: readonly string[];
  strong: string | null;
  /** Shown under their columns, and as wide as any cell. */
  totals: Row;
  ambiguous: ReadonlySet<string>;
};

export function measureColumns(shape: TableShape, ruler: Ruler): Measured[] {
  const { columns, rows, bars, strong, totals, ambiguous } = shape;
  const headings = presentAll(columns);
  return columns.map((column, index) => {
    const label = headings[index]?.label ?? column.name;
    const flow = flowOf(column, rows);
    const measure = (text: string): number => ruler(text, column.name === strong);
    const texts = rows.map((row) => textOf(row, column));
    const bar = bars.includes(column.name);
    const total =
      totals[column.name] === undefined ? 0 : ruler(formatCell(totals[column.name], column), true);
    const content = Math.max(widest(texts, measure), total);
    const room = CELL_PADDING + SAFETY;
    const heading = ruler(label) + SORT_ROOM;
    const broken = brokenHeading(label, ruler) + SORT_ROOM;
    const least =
      flow === "kept"
        ? content + (bar ? BAR_LEAST : 0)
        : leastText(texts, { flow, ambiguous, measure });
    return {
      name: column.name,
      flow,
      full: Math.max(heading, content + (bar ? BAR_ROOM : 0)) + room,
      least: Math.max(broken, least) + room,
    };
  });
}

function leastText(
  texts: readonly string[],
  {
    flow,
    ambiguous,
    measure,
  }: { flow: Flow; ambiguous: ReadonlySet<string>; measure: (text: string) => number },
): number {
  if (flow !== "person") return Math.min(widest(texts, measure), TEXT_LEAST);
  const whole = texts.filter((text) => ambiguous.has(text));
  const short = texts.filter((text) => !ambiguous.has(text)).map((text) => shortName(text));
  return Math.max(widest(whole, measure), Math.min(widest(short, measure), NAME_LEAST));
}

function sum(values: readonly number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

/** Texts share what is left: whoever needs less than an even share gives the rest away. */
function shareOut(texts: readonly Measured[], room: number): number[] {
  const given = texts.map(({ least }) => least);
  let left = room - sum(given);
  let open = texts.map((_text, index) => index);
  while (left > 1 && open.length > 0) {
    const share = left / open.length;
    for (const index of open) {
      const more = Math.min(share, (texts[index]?.full ?? 0) - (given[index] ?? 0));
      given[index] = (given[index] ?? 0) + more;
      left -= more;
    }
    open = open.filter((index) => (texts[index]?.full ?? 0) - (given[index] ?? 0) > 1);
  }
  return given;
}

/** What is left over is shared by the columns, so the rows reach both edges of the card. */
function spread(widths: readonly number[], spare: number): number[] {
  const more = Math.max(spare, 0) / widths.length;
  const shared = widths.map((width) => Math.floor(width + more));
  const rounding = Math.floor(sum(widths) + Math.max(spare, 0)) - sum(shared);
  return shared.map((width, index) => (index === 0 ? width + rounding : width));
}

export function neededWidth(columns: readonly Measured[]): number {
  return sum(columns.map(({ full }) => full));
}

/** The same with every heading in two lines: nothing is shortened yet. */
export function brokenWidth(columns: readonly Measured[]): number {
  return sum(brokenWidths(columns));
}

function brokenWidths(columns: readonly Measured[]): number[] {
  return columns.map(({ flow, full, least }) => (flow === "kept" ? least : full));
}

const NOBODY: ReadonlySet<string> = new Set();

/**
 * The width of each column in a table that has `available` pixels. What gives way, in order: the
 * headings break in two, people lose their middle names, texts end in an ellipsis, and at last the
 * table scrolls.
 */
export function fitColumns(columns: readonly Measured[], available: number): Fit {
  const spare = available - neededWidth(columns);
  const all = columns.map(({ full }) => full);
  if (spare >= 0) return { widths: spread(all, spare), shortened: NOBODY, scrolls: false };

  const broken = brokenWidths(columns);
  const left = available - sum(broken);
  if (left >= 0) return { widths: spread(broken, left), shortened: NOBODY, scrolls: false };

  const shortened = new Set(
    columns.filter(({ flow }) => flow === "person").map(({ name }) => name),
  );
  const texts = columns.filter(({ flow }) => flow === "text");
  const rest =
    available - sum(columns.filter(({ flow }) => flow !== "text").map((column) => column.least));
  const tight = sum(texts.map((column) => column.least)) > rest;
  const shares = tight
    ? texts.map(({ full, least }) => Math.max(least, Math.min(full, TEXT_SCROLLING)))
    : shareOut(texts, rest);
  let next = 0;
  const widths = columns.map(({ flow, least }) =>
    flow === "text" ? (shares[next++] ?? least) : least,
  );
  const pinned = columns[0];
  if (tight && pinned && pinned.flow !== "kept")
    widths[0] = Math.min(widths[0] ?? 0, Math.max(PINNED_LEAST, available * PINNED_SHARE));
  const missing = sum(widths) - available;
  return { widths: spread(widths, -missing), shortened, scrolls: missing > 0 };
}

/** Whether a cell leaves something out, and the name it leaves the middle of. */
export function writtenIn(
  text: string,
  {
    width,
    shortened,
    ambiguous,
    ruler,
  }: { width: number; shortened: boolean; ambiguous: ReadonlySet<string>; ruler: Ruler },
): { name: Name | null; cut: boolean } {
  const name = shortened && !ambiguous.has(text) ? partedName(text) : null;
  return { name, cut: name !== null || ruler(text) > width - CELL_PADDING };
}
