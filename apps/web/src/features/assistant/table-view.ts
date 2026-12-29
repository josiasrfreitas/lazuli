import type { AssistantColumn as Column, AssistantRow as Row } from "@lazuli/api";

import { amount, formatCell } from "./columns";
import { brokenWidth, neededWidth, type Measured } from "./table-fit";

/** A line of the body: a row, or the heading of the group that begins there. */
export type Line = { type: "row"; row: Row } | { type: "group"; label: string; count: number };

/** Rows gathered by the value they share, the groups in the order in which they first appear. */
export function groupRows(rows: readonly Row[], column: Column): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const label = formatCell(row[column.name], column);
    const group = groups.get(label);
    if (group) group.push(row);
    else groups.set(label, [row]);
  }
  return groups;
}

/** One page of grouped rows. A group that goes on from the page before is named again. */
export function groupedLines(
  groups: ReadonlyMap<string, readonly Row[]>,
  { offset, limit }: { offset: number; limit: number },
): Line[] {
  const placed = [...groups].flatMap(([label, rows]) => rows.map((row) => ({ label, row })));
  const page = placed.slice(offset, offset + limit);
  return page.flatMap(({ label, row }, index): Line[] => {
    const line = { type: "row", row } as const;
    if (index > 0 && page[index - 1]?.label === label) return [line];
    return [{ type: "group", label, count: groups.get(label)?.length ?? 0 }, line];
  });
}

/** The ends of a bar's scale, zero always among them. */
export function scaleOf(rows: readonly Row[], column: Column): { min: number; max: number } {
  let min = 0;
  let max = 0;
  for (const row of rows) {
    const value = amount(row[column.name], column) ?? 0;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { min, max };
}

/*
 * A card takes one of a few widths, so the edges of an answer line up instead of following each
 * table's own sum. In rem, the same as in the CSS. The conversation's column is `column`; only what
 * does not fit in it goes on to `wide`, to both sides of the column.
 */
export const SPANS = { narrow: 30, medium: 40, column: 60, wide: 68 } as const;
export type Span = keyof typeof SPANS;
const ORDER = ["narrow", "medium", "column", "wide"] as const satisfies readonly Span[];
/** The card's own padding at both sides, less the cells' that reach into it, and the frame. */
const CARD_ROOM = 6;

/** The most columns each card is expected to hold. */
const USUAL = { narrow: 2, medium: 4, column: 7, wide: Infinity } as const;

/** What the card will probably take, before its rows are here: the number of columns says it. */
export function expectedSpan(columns: number): Span {
  return ORDER.find((span) => columns <= USUAL[span]) ?? "wide";
}

export function roomIn(span: Span, { width, rem }: { width: number; rem: number }): number {
  return Math.floor(Math.min(width, SPANS[span] * rem) - CARD_ROOM);
}

/**
 * The narrowest card in which nothing is shortened. Before it leaves the column, a table breaks its
 * headings in two. Beside another part, the half it was given is the card.
 */
export function spanFor(
  columns: readonly Measured[],
  { width, rem, paged, half }: { width: number; rem: number; paged: boolean; half: boolean },
): Span {
  if (half) return "wide";
  const needed = neededWidth(columns);
  // The pager needs more than the narrowest card.
  const spans = paged ? ORDER.slice(1) : ORDER;
  const whole = spans.find((span) => roomIn(span, { width, rem }) >= needed);
  if (whole && whole !== "wide") return whole;
  return roomIn("column", { width, rem }) >= brokenWidth(columns) ? "column" : "wide";
}
