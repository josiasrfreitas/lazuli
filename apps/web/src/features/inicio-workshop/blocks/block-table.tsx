import {
  Table,
  TableBody,
  TableContainer,
  TableHeader,
  TableRow,
} from "@lazuli/ui/components/table";
import { TableCell, TableHead } from "@lazuli/ui/components/table-cells";
import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import motion from "../motion.module.css";
import { formatValue } from "./format";
import type { ResultColumn, Row, TableBlock } from "./spec";

/* The table block, on the shared operational table: numbers right-aligned, rows rising in turn. */

function sorted(rows: readonly Row[], sortBy: TableBlock["sortBy"]): Row[] {
  if (sortBy === undefined) return [...rows];
  const sign = sortBy.direction === "desc" ? -1 : 1;
  return rows.toSorted((left, right) => {
    const a = left[sortBy.column] ?? 0;
    const b = right[sortBy.column] ?? 0;
    return typeof a === "number" && typeof b === "number"
      ? sign * (a - b)
      : sign * String(a).localeCompare(String(b), "pt-BR");
  });
}

const NUMERIC = new Set<ResultColumn["type"]>(["number", "money", "percent"]);

export function BlockTable({
  block,
  columns,
  rows,
}: {
  block: TableBlock;
  columns: readonly ResultColumn[];
  rows: readonly Row[];
}): ReactElement {
  const shown = block.columns.flatMap((name) => columns.filter((column) => column.name === name));
  const body = sorted(rows, block.sortBy).slice(0, block.limit);
  return (
    <TableContainer>
      <Table aria-label={block.title ?? "Valores"} density="compact">
        <TableHeader>
          <TableRow>
            {shown.map((column) => (
              <TableHead className={cn(NUMERIC.has(column.type) && "text-right")} key={column.name}>
                {column.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody className={motion.stagger}>
          {body.map((row, index) => (
            <TableRow key={`${String(row[shown[0]?.name ?? ""])}-${index}`}>
              {shown.map((column) => (
                <TableCell
                  className={cn(NUMERIC.has(column.type) && "text-right tabular-nums")}
                  key={column.name}
                >
                  {formatValue({ value: row[column.name] ?? null, type: column.type })}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
