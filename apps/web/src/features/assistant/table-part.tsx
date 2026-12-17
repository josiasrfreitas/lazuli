"use client";

import type { AssistantColumn as Column, ResultWindow, AssistantRow as Row } from "@lazuli/api";
import { InlineSkeleton } from "@lazuli/ui/components/inline-skeleton";
import {
  Table,
  TableBody,
  TableContainer,
  TableFooter,
  TableHeader,
  TableRow,
} from "@lazuli/ui/components/table";
import { TableCell, TableHead } from "@lazuli/ui/components/table-cells";
import { TablePagination } from "@lazuli/ui/components/table-pagination";
import { cn } from "@lazuli/ui/lib/utils";
import { useEffect, useRef, useState, type ReactElement, type RefObject } from "react";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import motion from "../catalog-blocks/motion.module.css";
import answer from "../inicio/answer/answer.module.css";
import styles from "./assistant.module.css";
import { formatCell, isNumeric, presentAll } from "./columns";
import { Notice, ReadNotice } from "./part-frame";
import type { DataPart } from "./turn";
import { useResult, type ResultState } from "./use-result";

const PAGE_SIZE = 25;
/** Rows one can page through; past that the answer needs a filter, not more pages. */
const MAX_ROWS = 1000;
const NARROW_COLUMNS = 4;
const WAITING_ROWS = 6;

type TableRequest = Extract<DataPart, { type: "table" }>;
type Sort = { column: string; direction: "asc" | "desc" };

function count(total: number): string {
  return total === 1
    ? copyPt.assistantOneRow
    : formatMessage(copyPt.assistantRows, total.toLocaleString("pt-BR"));
}

/** What the table does not show, if anything. */
export function tableNotice({ total, cut }: { total: number; cut: boolean }): string | null {
  const records = total.toLocaleString("pt-BR");
  if (cut) return formatMessage(copyPt.assistantCut, records);
  if (total > MAX_ROWS)
    return formatMessage(copyPt.assistantTooLong, records, MAX_ROWS.toLocaleString("pt-BR"));
  return null;
}

/** The asked columns in the asked order; null when the result lacks one of them. */
function askedColumns(part: TableRequest, window: ResultWindow): Column[] | null {
  const found = part.columns.flatMap((name) =>
    window.columns.filter((column) => column.name === name),
  );
  return found.length === part.columns.length && found.length > 0 ? found : null;
}

function Cells({ columns, row }: { columns: readonly Column[]; row: Row }): ReactElement {
  return (
    <>
      {columns.map((column) => {
        const text = formatCell(row[column.name], column);
        return isNumeric(column) ? (
          <TableCell key={column.name} numeric>
            {text}
          </TableCell>
        ) : (
          <TableCell key={column.name}>
            <span className={answer.cellText} title={text}>
              {text}
            </span>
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

/** The rows on their way: lines the height of the real ones. */
function TableWaiting(): ReactElement {
  return (
    <div aria-hidden="true" className="grid gap-5 py-3" data-part-waiting="table">
      {Array.from({ length: WAITING_ROWS }, (_row, index) => (
        <span className="flex justify-between gap-6" key={index}>
          <InlineSkeleton className="w-2/5" />
          <InlineSkeleton className="w-20" />
        </span>
      ))}
    </div>
  );
}

/** A column starts ascending and turns around when asked again. */
function nextSort(column: string, sort: Sort | undefined): Sort {
  const again = sort?.column === column && sort.direction === "asc";
  return { column, direction: again ? "desc" : "asc" };
}

function sortedBy(
  column: string,
  sort: Sort | undefined,
): { sortDirection?: "ascending" | "descending" } {
  if (sort?.column !== column) return {};
  return { sortDirection: sort.direction === "asc" ? "ascending" : "descending" };
}

function Grid({
  columns,
  window,
  sort,
  onSort,
  title,
}: {
  columns: readonly Column[];
  window: ResultWindow;
  sort: Sort | undefined;
  onSort: (column: string) => void;
  title: string;
}): ReactElement {
  return (
    <Table
      aria-label={title}
      className={cn(columns.length <= NARROW_COLUMNS && "min-w-0")}
      density="compact"
    >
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
      <TableBody>
        {window.rows.map((row, index) => (
          <TableRow key={index}>
            <Cells columns={columns} row={row} />
          </TableRow>
        ))}
      </TableBody>
      {window.totals && !window.cut ? <TotalsRow columns={columns} totals={window.totals} /> : null}
    </Table>
  );
}

/** A new page or order starts from its first row. */
function useScrollReset(shown: ResultWindow | null): RefObject<HTMLDivElement | null> {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = frame.current?.querySelector("[data-slot=table-viewport]");
    if (viewport) viewport.scrollTop = 0;
  }, [shown]);
  return frame;
}

function Pages({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
}): ReactElement {
  return (
    <TablePagination
      itemLabel={{ singular: "registro", plural: "registros" }}
      onPageChange={onPage}
      page={page}
      pageCount={Math.ceil(Math.min(total, MAX_ROWS) / PAGE_SIZE)}
      pageSize={PAGE_SIZE}
      totalItems={total}
    />
  );
}

/** What a table says once its rows are here: nothing found, the rows, and what was left out. */
function TableBodyPart({
  window,
  columns,
  loading,
  title,
  order,
  pages,
}: {
  window: ResultWindow;
  columns: readonly Column[];
  loading: boolean;
  title: string;
  order: { sort: Sort | undefined; onSort: (column: string) => void };
  pages: { page: number; onPage: (page: number) => void };
}): ReactElement {
  const frame = useScrollReset(window);
  const notice = tableNotice(window);
  const paged = window.total > PAGE_SIZE;
  if (window.total === 0) return <p className={styles.notice}>{copyPt.assistantEmpty}</p>;
  return (
    <>
      <div
        aria-busy={loading}
        className={cn(styles.table, motion.enter)}
        data-paged={paged || undefined}
        ref={frame}
      >
        <TableContainer footer={paged ? <Pages {...pages} total={window.total} /> : undefined}>
          <Grid {...order} columns={columns} title={title} window={window} />
        </TableContainer>
      </div>
      {notice ? <p className={styles.notice}>{notice}</p> : null}
    </>
  );
}

/** The count beside the title, when there is no pager to say it. */
function RowCount({ total }: { total: number }): ReactElement | null {
  if (total === 0 || total > PAGE_SIZE) return null;
  return <p className={cn(answer.meta, motion.fade)}>{count(total)}</p>;
}

/** The page and order of the rows on screen, not of the ones asked for: the three change together. */
function placeOf(shown: ResultState["shown"]): { page: number; sort: Sort | undefined } {
  if (!shown) return { page: 1, sort: undefined };
  return { page: shown.offset / PAGE_SIZE + 1, sort: shown.sort };
}

export function TablePart({ part }: { part: TableRequest }): ReactElement {
  const [asked, setAsked] = useState<{ page: number; sort?: Sort }>({ page: 1 });
  const { window, shown, loading, failure, retry } = useResult({
    result: part.result,
    columns: part.columns,
    offset: (asked.page - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
    sort: asked.sort,
  });
  const { page, sort } = placeOf(shown);

  // Both follow what was asked for, which may still be on its way, not what is on screen.
  function onSort(column: string): void {
    setAsked((current) => ({ page: 1, sort: nextSort(column, current.sort) }));
  }

  function onPage(next: number): void {
    setAsked((current) => ({ ...current, page: next }));
  }

  const columns = window ? askedColumns(part, window) : null;
  if (failure)
    return <ReadNotice failure={failure} message={copyPt.assistantTableFailed} onRetry={retry} />;
  if (window && !columns) return <Notice message={copyPt.assistantTableFailed} />;
  return (
    <section aria-label={part.title} className={answer.card}>
      <header className={answer.header}>
        <h3 className={answer.title}>{part.title}</h3>
        {window ? <RowCount total={window.total} /> : null}
      </header>
      {window && columns ? (
        <TableBodyPart
          columns={columns}
          loading={loading}
          order={{ sort, onSort }}
          pages={{ page, onPage }}
          title={part.title}
          window={window}
        />
      ) : (
        <TableWaiting />
      )}
    </section>
  );
}
