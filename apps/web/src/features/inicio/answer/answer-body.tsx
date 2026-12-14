"use client";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { cn } from "@lazuli/ui/lib/utils";
import { Info } from "lucide-react";
import dynamic from "next/dynamic";
import type { ReactElement } from "react";

import motion from "../../catalog-blocks/motion.module.css";
import { BlockStat } from "../../catalog-blocks/block-stat";
import { ResultRefusal, ViewEmpty } from "../../catalog-blocks/result-states";
import {
  allEmpty,
  filterRows,
  resultOf,
  statValue,
  type Block,
  type ChartBlock,
  type OkResult,
  type Results,
  type StatBlock,
  type TableBlock,
} from "../../catalog-blocks/spec";
import type { AnswerChartSize } from "./answer-chart";
import { emptyColumn, emptySeries } from "./chart-rules";
import { AnswerTable } from "./answer-table";
import styles from "./answer.module.css";

/*
 * The body of an answer or a pinned chart: one composition for stats, chart and table (issue #365).
 * Stats sit side by side at their own width, the chart under them, the table last. What the results
 * cannot show is said once, in words, instead of drawing it empty:
 * - a series, a stat or a table column with no value at all (attendance not yet taken, grades not
 *   yet given) is left out and named in a note under the answer;
 * - a chart left with no series becomes that note;
 * - results with nothing recorded become the period's empty state; refusals show in place.
 */

const AnswerChart = dynamic(() => import("./answer-chart").then((module) => module.AnswerChart), {
  loading: () => <span className={cn(styles.chartLoading, motion.shimmer)} />,
});

type Drawn = { element: ReactElement | null; missing: string[] };

function labelOf(result: OkResult, column: string): string {
  return result.columns.find((candidate) => candidate.name === column)?.label ?? column;
}

function chartPart(
  block: ChartBlock,
  { result, size }: { result: OkResult; size: AnswerChartSize },
): Drawn {
  const rows = filterRows(result.rows, block.where);
  const kept = block.series.filter((series) => !emptySeries(rows, series.column));
  const missing = block.series
    .filter((series) => emptySeries(rows, series.column))
    .map((series) => series.label ?? labelOf(result, series.column));
  if (kept.length === 0) return { element: null, missing };
  // A right axis with nothing left of it moves to the left.
  const series = kept.some((one) => (one.axis ?? "left") === "left")
    ? kept
    : kept.map((one) => ({ ...one, axis: "left" as const }));
  return {
    missing,
    element: (
      <div className={styles.chartBlock}>
        {block.title ? <h4 className={styles.blockTitle}>{block.title}</h4> : null}
        <AnswerChart
          block={{ ...block, series }}
          columns={result.columns}
          rows={rows}
          size={size}
        />
      </div>
    ),
  };
}

function tablePart(
  block: TableBlock,
  { result, label }: { result: OkResult; label: string },
): Drawn {
  // The block's filter applies before its sort and limit, as in the shared renderer.
  const rows = filterRows(result.rows, block.where);
  const [first, ...others] = block.columns;
  const empty = others.filter((column) => emptyColumn(rows, column));
  const columns = [first ?? "", ...others.filter((column) => !empty.includes(column))];
  return {
    missing: empty.map((column) => labelOf(result, column)),
    element: (
      <div className={styles.tableBlock}>
        {block.title ? <h4 className={styles.blockTitle}>{block.title}</h4> : null}
        <AnswerTable
          block={{ ...block, columns }}
          columns={result.columns}
          label={block.title ?? label}
          rows={rows}
        />
      </div>
    ),
  };
}

function statMissing(block: StatBlock, results: Results): boolean {
  const result = resultOf(results, block.result);
  if (result.status !== "ok") return false;
  return (
    statValue({
      rows: filterRows(result.rows, block.where),
      column: block.column,
      aggregate: block.aggregate,
    }) === null
  );
}

/** Every result refused or invalid the same way: said once instead of per block. */
function sharedRefusal(results: Results): ReactElement | null {
  const values = Object.values(results);
  const first = values[0];
  if (first === undefined || first.status === "ok") return null;
  return values.every((result) => result.status === first.status) ? (
    <ResultRefusal result={first} />
  ) : null;
}

export function MissingNote({ labels }: { labels: readonly string[] }): ReactElement | null {
  const unique = [...new Set(labels)];
  if (unique.length === 0) return null;
  return (
    <p className={cn(styles.missing, motion.fade)}>
      <Info aria-hidden="true" className={styles.missingIcon} />
      <span>{formatMessage(copyPt.inicioAnswerMissing, unique.join(", "))}</span>
    </p>
  );
}

type DrawContext = {
  results: Results;
  chart: AnswerChartSize;
  label: string;
  tables: "always" | "with-chart-hidden";
  onRetry: (() => void) | undefined;
};

/** One block other than a stat: text, a refusal in place, or its chart or table. */
function drawBlock(
  { block, index }: { block: Exclude<Block, StatBlock>; index: number },
  { results, chart, label, onRetry }: DrawContext,
): Drawn {
  if (block.type === "text")
    return {
      missing: [],
      element: (
        <p className={styles.text} key={`text-${index}`}>
          {block.text}
        </p>
      ),
    };
  const result = resultOf(results, block.result);
  if (result.status !== "ok")
    return {
      missing: [],
      element: <ResultRefusal key={`refusal-${index}`} onRetry={onRetry} result={result} />,
    };
  const drawn =
    block.type === "chart"
      ? chartPart(block, { result, size: chart })
      : tablePart(block, { result, label });
  return {
    missing: drawn.missing,
    element: drawn.element ? <div key={`${block.type}-${index}`}>{drawn.element}</div> : null,
  };
}

function drawBlocks(
  blocks: readonly Block[],
  context: DrawContext,
): { parts: ReactElement[]; missing: string[] } {
  const parts: ReactElement[] = [];
  const missing: string[] = [];
  const hasChart = blocks.some((block) => block.type === "chart");
  for (const [index, block] of blocks.entries()) {
    if (block.type === "stat") continue;
    if (block.type === "table" && hasChart && context.tables === "with-chart-hidden") continue;
    const drawn = drawBlock({ block, index }, context);
    missing.push(...drawn.missing);
    if (drawn.element) parts.push(drawn.element);
  }
  return { parts, missing };
}

function StatRow({
  blocks,
  results,
}: {
  blocks: readonly StatBlock[];
  results: Results;
}): ReactElement | null {
  if (blocks.length === 0) return null;
  return (
    <div className={styles.stats}>
      {blocks.map((block) => (
        <div className={styles.stat} key={`${block.result}-${block.column}-${block.label}`}>
          <BlockStat block={block} results={results} size="sm" />
        </div>
      ))}
    </div>
  );
}

export function AnswerBody({
  blocks,
  results,
  chart = "md",
  label,
  emptyWhen,
  onRetry,
  keys,
  tables = "always",
}: {
  blocks: readonly Block[];
  results: Results;
  chart?: AnswerChartSize;
  /** What the answer is about, for the table's accessible name. */
  label: string;
  /** The period with its preposition, for the empty state. */
  emptyWhen: string;
  onRetry?: (() => void) | undefined;
  keys?: Readonly<Record<string, readonly string[]>>;
  /**
   * `with-chart-hidden` (a pinned card): a table beside a chart is left to the spreadsheet, so the
   * card stays the height of its chart; a table that is the whole answer still shows.
   */
  tables?: "always" | "with-chart-hidden";
}): ReactElement {
  const refusal = sharedRefusal(results);
  if (refusal) return refusal;
  if (allEmpty(results, keys)) return <ViewEmpty when={emptyWhen} />;
  const stats = blocks.filter((block): block is StatBlock => block.type === "stat");
  const shownStats = stats.filter(
    (block) => resultOf(results, block.result).status === "ok" && !statMissing(block, results),
  );
  const missing = stats.filter((block) => statMissing(block, results)).map((block) => block.label);
  const drawn = drawBlocks(blocks, { results, chart, label, tables, onRetry });
  missing.push(...drawn.missing);
  return (
    <div className={cn(styles.body, motion.stagger)}>
      <StatRow blocks={shownStats} results={results} />
      {drawn.parts}
      <MissingNote labels={missing} />
    </div>
  );
}
