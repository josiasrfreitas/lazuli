"use client";

import type { AssistantColumn as Column, AssistantRow as Row } from "@lazuli/api";
import { Table, TableBody, TableFooter, TableHeader, TableRow } from "@lazuli/ui/components/table";
import { TableCell, TableHead } from "@lazuli/ui/components/table-cells";
import type { CSSProperties, ReactElement } from "react";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useTweenedNumber } from "../catalog-blocks/use-motion";
import styles from "./assistant.module.css";
import { amount, formatCell, isNumeric, presentAll } from "./columns";
import { writtenIn, type Ruler } from "./table-fit";
import type { Line } from "./table-view";

const FULL = 100;

/** Where a cell stands, as the keyboard remembers it. */
export function cellPlace(line: number, column: Column): string {
  return `${String(line)}:${column.name}`;
}

export type Sort = { column: string; direction: "asc" | "desc" };

/** How the cells are written: the widths found for them, and what the answer asked to stand out. */
export type Writing = {
  /** Null before anything was measured: the browser lays the table out by itself. */
  fit: { widths: readonly number[]; shortened: ReadonlySet<string>; ruler: Ruler } | null;
  ambiguous: ReadonlySet<string>;
  strong: string | null;
  /** The columns drawn with a bar, each with the ends of its scale. */
  bars: ReadonlyMap<string, { min: number; max: number }>;
  /** The shortened cell that Tab stops at; the first one until another is chosen. */
  stop: string | null;
};

function share(value: number, { min, max }: { min: number; max: number }): number {
  return max > min ? ((value - min) / (max - min)) * FULL : 0;
}

/** A value's length beside it, from the zero of its column; below zero it runs the other way. */
function ValueBar({
  value,
  scale,
}: {
  value: number;
  scale: { min: number; max: number };
}): ReactElement {
  const shown = useTweenedNumber(value);
  const zero = share(0, scale);
  const end = share(shown, scale);
  return (
    <svg aria-hidden="true" className={styles.bar}>
      <rect
        data-below={value < 0 || undefined}
        height="100%"
        rx="2"
        width={`${String(Math.abs(end - zero))}%`}
        x={`${String(Math.min(zero, end))}%`}
      />
    </svg>
  );
}

/**
 * The whole text is always in the cell, for whoever copies or listens to it: a name hides its
 * middle, and what is still too long ends in an ellipsis.
 */
function TextCell({
  text,
  column,
  width,
  place,
  writing,
}: {
  text: string;
  column: Column;
  width: number | undefined;
  place: string;
  writing: Writing;
}): ReactElement {
  const { fit, ambiguous, stop } = writing;
  const { name, cut } =
    fit && width !== undefined
      ? writtenIn(text, {
          width,
          shortened: fit.shortened.has(column.name),
          ambiguous,
          ruler: fit.ruler,
        })
      : { name: null, cut: false };
  return (
    <span
      className={styles.cellText}
      data-column={cut ? column.name : undefined}
      data-cut={cut ? place : undefined}
      tabIndex={cut ? (stop === place ? 0 : -1) : undefined}
    >
      {name ? (
        <>
          {name.first} <span className={styles.middleName}>{name.middle} </span>
          {name.last}
        </>
      ) : (
        text
      )}
    </span>
  );
}

function Cells({
  columns,
  row,
  index,
  writing,
}: {
  columns: readonly Column[];
  row: Row;
  index: number;
  writing: Writing;
}): ReactElement {
  return (
    <>
      {columns.map((column, position) => {
        const text = formatCell(row[column.name], column);
        const scale = writing.bars.get(column.name);
        const value = scale ? amount(row[column.name], column) : null;
        const strong = writing.strong === column.name || undefined;
        if (!isNumeric(column))
          return (
            <TableCell data-strong={strong} key={column.name}>
              <TextCell
                column={column}
                place={cellPlace(index, column)}
                text={text}
                width={writing.fit?.widths[position]}
                writing={writing}
              />
            </TableCell>
          );
        return (
          <TableCell data-strong={strong} key={column.name} numeric>
            {scale && value !== null ? (
              <span className={styles.barCell}>
                <ValueBar scale={scale} value={value} />
                {text}
              </span>
            ) : (
              text
            )}
          </TableCell>
        );
      })}
    </>
  );
}

function TotalsRow({
  columns,
  totals,
}: {
  columns: readonly Column[];
  totals: Row;
}): ReactElement | null {
  if (!columns.some((column) => isNumeric(column) && totals[column.name] !== undefined))
    return null;
  return (
    <TableFooter>
      <TableRow interactive={false}>
        {columns.map((column, index) => {
          const known = isNumeric(column) && totals[column.name] !== undefined;
          const first = index === 0 ? copyPt.total : "";
          return (
            <TableCell key={column.name} numeric={isNumeric(column)}>
              {known ? formatCell(totals[column.name], column) : first}
            </TableCell>
          );
        })}
      </TableRow>
    </TableFooter>
  );
}

function sortedBy(
  column: string,
  sort: Sort | undefined,
): { sortDirection?: "ascending" | "descending" } {
  if (sort?.column !== column) return {};
  return { sortDirection: sort.direction === "asc" ? "ascending" : "descending" };
}

function Headings({
  columns,
  sort,
  onSort,
}: {
  columns: readonly Column[];
  sort: Sort | undefined;
  onSort: (column: string) => void;
}): ReactElement {
  return (
    <TableHeader>
      <TableRow interactive={false}>
        {presentAll(columns).map((shown, index) => {
          const column = columns[index];
          return (
            <TableHead
              key={shown.name}
              numeric={column ? isNumeric(column) : false}
              onSort={() => onSort(shown.name)}
              {...sortedBy(shown.name, sort)}
            >
              {shown.label}
            </TableHead>
          );
        })}
      </TableRow>
    </TableHeader>
  );
}

/** What heads the rows of one group: the value they share, and how many they are in all. */
function GroupRow({
  line,
  span,
}: {
  line: Extract<Line, { type: "group" }>;
  span: number;
}): ReactElement {
  return (
    <TableRow data-group="" interactive={false}>
      <TableCell colSpan={span}>
        <span className={styles.groupName}>{line.label}</span>
        <span className={styles.groupCount}>
          {line.count === 1
            ? copyPt.assistantOneRow
            : formatMessage(copyPt.assistantRows, line.count.toLocaleString("pt-BR"))}
        </span>
      </TableCell>
    </TableRow>
  );
}

export function TableGrid({
  columns,
  lines,
  missing,
  page,
  totals,
  title,
  order,
  writing,
}: {
  columns: readonly Column[];
  lines: readonly Line[];
  /** Rows a last page lacks: their room is kept, so the pager stays under the pointer. */
  missing: number;
  /** What tells one page of rows from another. */
  page: string;
  totals: Row | null;
  title: string;
  order: { sort: Sort | undefined; onSort: (column: string) => void };
  writing: Writing;
}): ReactElement {
  const { fit } = writing;
  return (
    <Table
      aria-label={title}
      className="min-w-0"
      data-fitted={fit ? "" : undefined}
      density="compact"
    >
      {fit ? (
        <colgroup>
          {columns.map((column, index) => (
            <col key={column.name} width={fit.widths[index]} />
          ))}
        </colgroup>
      ) : null}
      <Headings {...order} columns={columns} />
      {/* Another page or order is other rows: they fade in where the last ones were. */}
      <TableBody key={page}>
        {lines.map((line, index) =>
          line.type === "group" ? (
            <GroupRow key={`group-${line.label}`} line={line} span={columns.length} />
          ) : (
            <TableRow key={index}>
              <Cells columns={columns} index={index} row={line.row} writing={writing} />
            </TableRow>
          ),
        )}
        {missing > 0 ? (
          <tr aria-hidden="true" className={styles.missing}>
            <td colSpan={columns.length} style={{ "--missing-rows": missing } as CSSProperties} />
          </tr>
        ) : null}
      </TableBody>
      {totals ? <TotalsRow columns={columns} totals={totals} /> : null}
    </Table>
  );
}
