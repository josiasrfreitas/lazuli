"use client";

import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import { BlockChart } from "../blocks/block-chart";
import { BlockStat } from "../blocks/block-stat";
import { BlockTable } from "../blocks/block-table";
import { ResultRefusal } from "../blocks/result-states";
import {
  filterRows,
  resultOf,
  type Block,
  type ChartBlock,
  type Results,
  type TableBlock,
} from "../blocks/spec";
import { SpreadsheetAction } from "../blocks/spreadsheet-action";
import motion from "../motion.module.css";
import styles from "./alt-b.module.css";

/*
 * Alternative B lays a specification out as a report: each number in its own tile, then the chart
 * and the table (side by side on wide screens), each panel with its own spreadsheet action. Pending blocks keep their
 * place with a sweep, so nothing jumps when they arrive.
 */

function ChartPanel({ block, results }: { block: ChartBlock; results: Results }): ReactElement {
  const result = resultOf(results, block.result);
  if (result.status !== "ok") return <ResultRefusal result={result} />;
  return (
    <section className={cn(styles.panel, motion.enter)}>
      <div className={styles.panelHead}>
        <h3 className={styles.panelTitle}>{block.title ?? "Gráfico"}</h3>
        <span className="ml-auto">
          <SpreadsheetAction title={block.title ?? "Gráfico"} />
        </span>
      </div>
      <BlockChart
        block={block}
        columns={result.columns}
        rows={filterRows(result.rows, block.where)}
        size="lg"
      />
    </section>
  );
}

function TablePanel({ block, results }: { block: TableBlock; results: Results }): ReactElement {
  const result = resultOf(results, block.result);
  if (result.status !== "ok") return <ResultRefusal result={result} />;
  return (
    <section className={cn(styles.panel, motion.enter)}>
      <h3 className={styles.panelTitle}>{block.title ?? "Valores"}</h3>
      <BlockTable block={block} columns={result.columns} rows={result.rows} />
    </section>
  );
}

function Pending({ tall }: { tall: boolean }): ReactElement {
  return (
    <span className={cn("block rounded-lg bg-muted", tall ? "h-80" : "h-24", motion.shimmer)} />
  );
}

export function ReportBlocks({
  blocks,
  results,
  arrived,
}: {
  blocks: readonly Block[];
  results: Results;
  /** How many blocks have arrived; the rest keep their place, pending. */
  arrived: number;
}): ReactElement {
  const shown = blocks.slice(0, arrived);
  const stats = shown.filter((block) => block.type === "stat");
  const charts = shown.filter((block) => block.type === "chart");
  const tables = shown.filter((block) => block.type === "table");
  const waitingStats = blocks.filter((block) => block.type === "stat").length > stats.length;
  const waitingWide =
    blocks.filter((block) => block.type !== "stat").length > charts.length + tables.length;
  return (
    <div className="grid gap-3">
      {stats.length > 0 || waitingStats ? (
        <div className={cn(styles.tiles, motion.stagger)}>
          {stats.map((block) => (
            <div className={styles.tile} key={`${block.result}-${block.column}`}>
              <BlockStat block={block} results={results} size="lg" />
            </div>
          ))}
          {waitingStats ? <Pending tall={false} /> : null}
        </div>
      ) : null}
      {charts.length + tables.length > 0 || waitingWide ? (
        <div className={styles.spread}>
          {charts.map((block, index) => (
            <ChartPanel block={block} key={`chart-${index}`} results={results} />
          ))}
          {tables.map((block, index) => (
            <TablePanel block={block} key={`table-${index}`} results={results} />
          ))}
          {waitingWide ? <Pending tall /> : null}
        </div>
      ) : null}
    </div>
  );
}
