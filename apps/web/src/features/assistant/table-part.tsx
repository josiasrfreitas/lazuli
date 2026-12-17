"use client";

import type { AssistantColumn as Column, AssistantRow as Row, ResultWindow } from "@lazuli/api";
import { Button } from "@lazuli/ui/components/button";
import { InlineSkeleton } from "@lazuli/ui/components/inline-skeleton";
import { TableContainer } from "@lazuli/ui/components/table";
import { TablePagination } from "@lazuli/ui/components/table-pagination";
import { Tooltip, TooltipContent } from "@lazuli/ui/components/tooltip";
import { cn } from "@lazuli/ui/lib/utils";
import { useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import motion from "../catalog-blocks/motion.module.css";
import answer from "../inicio/answer/answer.module.css";
import styles from "./assistant.module.css";
import { formatCell, isNumeric } from "./columns";
import { Notice, ReadNotice } from "./part-frame";
import { ambiguousIn, fitColumns, measureColumns, writtenIn } from "./table-fit";
import { cellPlace, TableGrid, type Sort, type Writing } from "./table-grid";
import {
  expectedSpan,
  groupedLines,
  groupRows,
  roomIn,
  scaleOf,
  spanFor,
  type Line,
  type Span,
} from "./table-view";
import type { DataPart } from "./turn";
import { useCutReading } from "./use-cut-reading";
import { useResult, type ResultState } from "./use-result";
import { useRoom, type Room } from "./use-room";

/** A page that fits on the screen with its heading and pager, so it never scrolls inside itself. */
const PAGE_SIZE = 15;
/** Rows one can page through; past that the answer needs a filter, not more pages. */
const MAX_ROWS = 1000;
/** Rows of one read when all of them are needed at once. */
const READ_SIZE = 100;
const WAITING_ROWS = 6;

type TableRequest = Extract<DataPart, { type: "table" }>;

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

/** The rows on their way: lines the height of the real ones. */
function TableWaiting({ rows }: { rows: number }): ReactElement {
  return (
    <div aria-hidden="true" className={styles.waitingRows} data-part-waiting="table">
      {Array.from({ length: rows }, (_row, index) => (
        <span className="flex items-center justify-between gap-6" key={index}>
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

type Asked = { page: number; size: number; sort: Sort | undefined };

/** The page and order of the rows on screen, not of the ones asked for: they change together. */
function placeOf(shown: ResultState["shown"], asked: Asked): Asked {
  if (!shown) return asked;
  return { page: shown.offset / shown.limit + 1, size: shown.limit, sort: shown.sort };
}

type View = {
  window: ResultWindow;
  columns: Column[];
  lines: Line[];
  /** Every row read so far, so the columns keep their widths from page to page. */
  seen: readonly Row[];
  place: Asked;
};

/** Rows join the ones already seen; the widths only ever grow. */
function useSeen(window: ResultWindow | null): readonly Row[] {
  const [seen, setSeen] = useState<{ last: ResultWindow | null; rows: readonly Row[] }>({
    last: null,
    rows: [],
  });
  if (!window || window === seen.last) return seen.rows;
  const rows = [...seen.rows, ...window.rows];
  setSeen({ last: window, rows });
  return rows;
}

/**
 * The rows to draw. Grouping needs them all: the server orders by one column only, and a group cut
 * by a page would say it has fewer rows than it does.
 */
function useView(
  part: TableRequest,
  asked: Asked,
): { view: View | null } & Omit<ResultState, "shown"> {
  const group = part.style?.groupBy ?? null;
  const { page, size, sort } = asked;
  const result = useResult(
    {
      result: part.result,
      columns: part.columns,
      offset: group ? 0 : (page - 1) * size,
      limit: group ? READ_SIZE : size,
      sort,
    },
    group ? MAX_ROWS : size,
  );
  const { window, shown } = result;
  const seen = useSeen(window);
  const view = useMemo((): View | null => {
    const columns = window && askedColumns(part, window);
    if (!window || !columns) return null;
    const by = columns.find((column) => column.name === group);
    if (!by) {
      const lines = window.rows.map((row) => ({ type: "row", row }) as const);
      return { window, columns, lines, seen, place: placeOf(shown, { page, size, sort }) };
    }
    return {
      window,
      columns: columns.length > 1 ? columns.filter((column) => column !== by) : columns,
      lines: groupedLines(groupRows(window.rows, by), { offset: (page - 1) * size, limit: size }),
      seen,
      place: { page, size, sort: shown?.sort },
    };
  }, [group, page, part, seen, shown, size, sort, window]);
  return { ...result, view };
}

type Layout = { span: Span; scrolls: boolean; writing: Omit<Writing, "stop"> };

function totalsOf(part: TableRequest, window: ResultWindow): Row | null {
  if (part.totalValues) return part.totalValues;
  return window.cut ? null : (window.totals ?? null);
}

/** What the answer asked for and what the place allows, turned into widths. */
function layoutOf(
  part: TableRequest,
  { view, room, bars = part.style?.bars ?? [] }: { view: View; room: Room | null; bars?: string[] },
): Layout {
  const { columns, seen, window } = view;
  const strong = part.style?.emphasis ?? null;
  const ambiguous = ambiguousIn(columns, seen);
  const drawn = columns.filter((column) => bars.includes(column.name));
  const writing = {
    ambiguous,
    strong,
    bars: new Map(drawn.map((column) => [column.name, scaleOf(seen, column)])),
  };
  if (!room)
    return {
      span: expectedSpan(columns.length),
      scrolls: false,
      writing: { ...writing, fit: null },
    };
  const totals = totalsOf(part, window) ?? {};
  const measured = measureColumns(
    { columns, rows: seen, bars, strong, totals, ambiguous },
    room.ruler,
  );
  const span = spanFor(measured, {
    ...room,
    half: part.width === "half",
    paged: window.total > view.place.size,
  });
  const { scrolls, ...fit } = fitColumns(measured, roomIn(span, room));
  // A bar only repeats its value: it goes before any value is left out of sight.
  if (scrolls && drawn.length > 0) return layoutOf(part, { view, room, bars: [] });
  return { span, scrolls, writing: { ...writing, fit: { ...fit, ruler: room.ruler } } };
}

/** Under the rows: the pages, or the way to the rest when the answer asked for the first few. */
function Foot({
  total,
  place,
  few,
  onPage,
  onAll,
}: {
  total: number;
  place: Asked;
  few: boolean;
  onPage: (page: number) => void;
  onAll: () => void;
}): ReactElement {
  if (few)
    return (
      <div className={styles.all}>
        <Button onClick={onAll} size="sm" variant="ghost">
          {formatMessage(copyPt.assistantShowAll, total.toLocaleString("pt-BR"))}
        </Button>
      </div>
    );
  return (
    <TablePagination
      itemLabel={{ singular: "registro", plural: "registros" }}
      onPageChange={onPage}
      page={place.page}
      pageCount={Math.ceil(Math.min(total, MAX_ROWS) / place.size)}
      pageSize={place.size}
      totalItems={total}
    />
  );
}

function rowsIn(lines: readonly Line[]): number {
  return lines.filter((line) => line.type === "row").length;
}

/** The cells that leave something out, in reading order. */
function cutPlaces({ columns, lines }: View, { fit, ambiguous }: Layout["writing"]): string[] {
  if (!fit) return [];
  return lines.flatMap((line, index) =>
    line.type === "group"
      ? []
      : columns.flatMap((column, position) => {
          const width = fit.widths[position];
          if (isNumeric(column) || width === undefined) return [];
          const text = formatCell(line.row[column.name], column);
          const { cut } = writtenIn(text, {
            width,
            shortened: fit.shortened.has(column.name),
            ambiguous,
            ruler: fit.ruler,
          });
          return cut ? [cellPlace(index, column)] : [];
        }),
  );
}

/** The rows themselves, with the one tooltip that reads whatever had no room. */
function TableBox({
  part,
  view,
  layout,
  loading,
  onSort,
  foot,
}: {
  part: TableRequest;
  view: View;
  layout: Layout;
  loading: boolean;
  onSort: (column: string) => void;
  foot: ReactElement | null;
}): ReactElement {
  const { cut, stop, handlers } = useCutReading();
  const { window, columns, lines, place } = view;
  const cuts = cutPlaces(view, layout.writing);
  const missing = place.page > 1 ? Math.max(0, place.size - rowsIn(lines)) : 0;
  return (
    <div
      {...handlers}
      aria-busy={loading}
      className={cn(styles.table, motion.enter)}
      data-density={part.style?.density ?? undefined}
      data-scrolls={layout.scrolls || undefined}
    >
      <TableContainer footer={foot ?? undefined}>
        <TableGrid
          columns={columns}
          lines={lines}
          missing={missing}
          order={{ sort: place.sort, onSort }}
          page={`${String(place.page)}${JSON.stringify(place.sort)}`}
          title={part.title}
          totals={totalsOf(part, window)}
          writing={{
            ...layout.writing,
            stop: cuts.find((one) => one === stop) ?? cuts[0] ?? null,
          }}
        />
      </TableContainer>
      <Tooltip open={cut !== null}>
        <TooltipContent anchor={cut?.element}>{cut?.text}</TooltipContent>
      </Tooltip>
    </div>
  );
}

/** The rows a table first shows: the few the answer asked for, or a page. */
function firstAsked({ style }: TableRequest): Asked {
  return { page: 1, size: style?.rows ?? PAGE_SIZE, sort: style?.sort ?? undefined };
}

/** What the card holds once the rows are here: nothing found, the table, and what it left out. */
function TableContent({
  part,
  view,
  room,
  loading,
  onAsk,
}: {
  part: TableRequest;
  view: View;
  room: Room | null;
  loading: boolean;
  /** What is asked next follows what was asked last, which may still be on its way. */
  onAsk: (change: (current: Asked) => Asked) => void;
}): ReactElement {
  const [opened, setOpened] = useState(false);
  const { window, place } = view;
  const { total } = window;
  const layout = layoutOf(part, { view, room });
  const few = !opened && typeof part.style?.rows === "number";
  const paged = total > place.size;
  const notice = tableNotice(window);
  return (
    <TableCard
      count={total > 0 && (few || !paged) ? count(total) : null}
      span={layout.span}
      title={part.title}
    >
      {total === 0 ? (
        <p className={styles.notice}>{copyPt.assistantEmpty}</p>
      ) : (
        <TableBox
          foot={
            paged ? (
              <Foot
                few={few}
                onAll={() => {
                  setOpened(true);
                  onAsk((current) => ({ ...current, size: PAGE_SIZE }));
                }}
                onPage={(page) => onAsk((current) => ({ ...current, page }))}
                place={place}
                total={total}
              />
            ) : null
          }
          layout={layout}
          loading={loading}
          onSort={(column) =>
            onAsk((current) => ({ ...current, page: 1, sort: nextSort(column, current.sort) }))
          }
          part={part}
          view={view}
        />
      )}
      {notice ? <p className={styles.notice}>{notice}</p> : null}
    </TableCard>
  );
}

function TableCard({
  title,
  count: records,
  span,
  children,
}: {
  title: string;
  /** The count, when there is no pager to say it. */
  count: string | null;
  span: Span;
  children: ReactNode;
}): ReactElement {
  return (
    <section aria-label={title} className={cn(answer.card, styles.card)} data-span={span}>
      <header className={answer.header}>
        <h3 className={answer.title}>{title}</h3>
        {records ? <p className={cn(answer.meta, motion.fade)}>{records}</p> : null}
      </header>
      {children}
    </section>
  );
}

export function TablePart({ part }: { part: TableRequest }): ReactElement {
  const place = useRef<HTMLDivElement>(null);
  const room = useRoom(place);
  const [asked, setAsked] = useState<Asked>(() => firstAsked(part));
  const { view, window, loading, failure, retry } = useView(part, asked);

  if (failure)
    return <ReadNotice failure={failure} message={copyPt.assistantTableFailed} onRetry={retry} />;
  if (window && !view) return <Notice message={copyPt.assistantTableFailed} />;
  return (
    <div className={styles.place} ref={place}>
      {view ? (
        <TableContent loading={loading} onAsk={setAsked} part={part} room={room} view={view} />
      ) : (
        <TableCard count={null} span={expectedSpan(part.columns.length)} title={part.title}>
          <TableWaiting rows={Math.min(asked.size, WAITING_ROWS)} />
        </TableCard>
      )}
    </div>
  );
}
