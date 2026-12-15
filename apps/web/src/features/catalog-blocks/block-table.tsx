import copyPt from "../../i18n/pt";
import {
  Table,
  TableBody,
  TableContainer,
  TableHeader,
  TableRow,
} from "@lazuli/ui/components/table";
import { TableCell, TableHead } from "@lazuli/ui/components/table-cells";
import { cn } from "@lazuli/ui/lib/utils";
import { useState, type ReactNode, type ReactElement } from "react";

import motion from "./motion.module.css";
import { formatValue } from "./format";
import type { ResultColumn, Row, TableBlock } from "./spec";

/*
 * The table block, on the shared operational table: numbers right-aligned, rows rising in turn. A
 * table of a few columns drops the table's minimum width so it fits a narrow card; a wider one
 * keeps it and scrolls sideways in its container.
 */

function sorted(rows: readonly Row[], sortBy: TableBlock["sortBy"]): Row[] {
  if (sortBy === undefined) return [...rows];
  const sign = sortBy.direction === "desc" ? -1 : 1;
  return rows.toSorted((left, right) => {
    const first = left[sortBy.column] ?? 0;
    const second = right[sortBy.column] ?? 0;
    return typeof first === "number" && typeof second === "number"
      ? sign * (first - second)
      : sign * String(first).localeCompare(String(second), "pt-BR");
  });
}

const NUMERIC = new Set<ResultColumn["type"]>(["number", "money", "percent"]);
/** Up to this many columns fit a narrow card without the table's default scroll width. */
const NARROW_COLUMNS = 4;

export function useTableSort(): { sort: TableBlock["sortBy"]; onSort: (column: string) => void } {
  const [sort, setSort] = useState<TableBlock["sortBy"]>();
  function onSort(column: string): void {
    setSort((previous) => ({
      column,
      direction: previous?.column === column && previous.direction === "asc" ? "desc" : "asc",
    }));
  }
  return { sort, onSort };
}

type BlockTableProps = {
  notes?: Record<string, string | undefined>;
  block: TableBlock;
  formatCell?: (cell: Parameters<typeof formatValue>[0], column: string) => ReactNode;
  onSort?: (name: string) => void;
  columns: readonly ResultColumn[];
  rows: readonly Row[];
};

export function BlockTable({
  notes,
  block,
  formatCell = formatValue,
  onSort,
  columns,
  rows,
}: BlockTableProps): ReactElement {
  const shown = block.columns.flatMap((name) => columns.filter((column) => column.name === name));
  const pinned = block.result === "local" ? shown[0] : undefined;
  const body = sorted(rows, block.sortBy).slice(0, block.limit);
  return (
    <div className={motion.rows}>
      <TableContainer>
        <Table
          aria-label={block.title ?? copyPt.analyticsValues}
          className={cn(shown.length <= NARROW_COLUMNS && "min-w-0")}
          density="compact"
        >
          <TableHeader>
            <TableRow>
              <Headings {...{ shown, notes, pinned, onSort, block }} />
            </TableRow>
          </TableHeader>
          <TableBody>
            {body.map((row, index) => (
              <TableRow key={`${String(row[shown[0]?.name ?? ""])}-${index}`}>
                {shown.map((column) => (
                  <TableCell
                    className={cn(
                      NUMERIC.has(column.type) && "text-right tabular-nums",
                      (column.name === "mes" || column.name === "turma") && "whitespace-nowrap",
                      column === pinned &&
                        column.type === "category" &&
                        "sticky left-0 z-10 bg-card",
                    )}
                    key={column.name}
                  >
                    {formatCell(
                      { value: row[column.name] ?? null, type: column.type },
                      column.name,
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </div>
  );
}

function hasNote(notes: BlockTableProps["notes"], name: string): boolean {
  return Boolean(notes?.[name]);
}
function columnHeading(column: ResultColumn, note?: string): ReactNode {
  if (!note) return column.label;
  return (
    <span className="block max-w-48 whitespace-normal py-1">
      {column.label}
      <span className="block text-micro font-normal">{note}</span>
    </span>
  );
}
function Headings({
  shown,
  notes,
  pinned,
  onSort,
  block,
}: {
  shown: ResultColumn[];
  notes: BlockTableProps["notes"];
  pinned: ResultColumn | undefined;
  onSort: BlockTableProps["onSort"];
  block: TableBlock;
}): ReactElement {
  return (
    <>
      {" "}
      {shown.map((column) => (
        <TableHead
          className={cn(
            NUMERIC.has(column.type) && "text-right",
            hasNote(notes, column.name) && "min-w-40 align-top [&_button]:h-auto",
            column === pinned &&
              column.type === "category" &&
              "sticky left-0 z-10 border-b border-border bg-card",
          )}
          {...(onSort
            ? { onSort: () => onSort(column.name), numeric: NUMERIC.has(column.type) }
            : {})}
          {...(block.sortBy?.column === column.name
            ? {
                sortDirection:
                  block.sortBy.direction === "asc"
                    ? ("ascending" as const)
                    : ("descending" as const),
              }
            : {})}
          key={column.name}
        >
          {columnHeading(column, notes?.[column.name])}
        </TableHead>
      ))}
    </>
  );
}
