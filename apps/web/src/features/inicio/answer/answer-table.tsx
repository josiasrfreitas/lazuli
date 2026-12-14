"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { Button } from "@lazuli/ui/components/button";
import {
  Table,
  TableBody,
  TableContainer,
  TableHeader,
  TableRow,
} from "@lazuli/ui/components/table";
import { TableCell, TableHead } from "@lazuli/ui/components/table-cells";
import { cn } from "@lazuli/ui/lib/utils";
import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactElement } from "react";

import motion from "../../catalog-blocks/motion.module.css";
import { formatValue } from "../../catalog-blocks/format";
import type { ResultColumn, Row, TableBlock } from "../../catalog-blocks/spec";
import styles from "./answer.module.css";

/*
 * The table of an answer, on the shared operational table: the first rows in place, the rest one
 * click away inside a bounded, scrolling frame with a sticky header, so a 50-row answer never
 * pushes the conversation off screen. Long names stop at the column's width with an ellipsis (the
 * full name in the title); numbers align right in tabular figures.
 */

const NUMERIC = new Set<ResultColumn["type"]>(["number", "money", "percent"]);
/** Rows shown before "Mostrar as N linhas". */
export const PREVIEW_ROWS = 8;
const NARROW_COLUMNS = 4;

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

function AnswerRows({
  rows,
  shown,
}: {
  rows: readonly Row[];
  shown: readonly ResultColumn[];
}): ReactElement {
  return (
    <TableBody>
      {rows.map((row, index) => (
        <TableRow key={`${String(row[shown[0]?.name ?? ""])}-${index}`}>
          {shown.map((column) => {
            const text = formatValue({ value: row[column.name] ?? null, type: column.type });
            return NUMERIC.has(column.type) ? (
              <TableCell className="text-right tabular-nums" key={column.name}>
                {text}
              </TableCell>
            ) : (
              <TableCell key={column.name}>
                <span className={styles.cellText} title={text}>
                  {text}
                </span>
              </TableCell>
            );
          })}
        </TableRow>
      ))}
    </TableBody>
  );
}

export function AnswerTable({
  block,
  columns,
  rows,
  label,
}: {
  block: TableBlock;
  columns: readonly ResultColumn[];
  rows: readonly Row[];
  label: string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const regionId = useId();
  const shown = block.columns.flatMap((name) => columns.filter((column) => column.name === name));
  const body = sorted(rows, block.sortBy).slice(0, block.limit);
  const visible = open ? body : body.slice(0, PREVIEW_ROWS);
  const more = body.length - PREVIEW_ROWS;
  return (
    <div className={cn("grid gap-2", motion.rows, styles.table)} data-open={open}>
      <TableContainer id={regionId}>
        <Table
          aria-label={label}
          className={cn(shown.length <= NARROW_COLUMNS && "min-w-0")}
          density="compact"
        >
          <TableHeader>
            <TableRow>
              {shown.map((column) => (
                <TableHead
                  className={cn(NUMERIC.has(column.type) && "text-right")}
                  key={column.name}
                >
                  {column.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <AnswerRows rows={visible} shown={shown} />
        </Table>
      </TableContainer>
      {more > 0 ? (
        <Button
          aria-controls={regionId}
          aria-expanded={open}
          className="justify-self-start"
          onClick={() => setOpen((current) => !current)}
          size="sm"
          variant="ghost"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn(styles.moreIcon, motion.chevron)}
            data-open={open}
          />
          {open
            ? copyPt.inicioAnswerFewerRows
            : formatMessage(copyPt.inicioAnswerAllRows, body.length.toLocaleString("pt-BR"))}
        </Button>
      ) : null}
    </div>
  );
}
