"use client";

import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import motion from "./motion.module.css";
import dynamic from "next/dynamic";
import type { ChartSize } from "./block-chart";
import { BlockStat, type StatSize } from "./block-stat";
import { BlockTable } from "./block-table";
import { ResultRefusal, ViewLoading } from "./result-states";
import { filterRows, resultOf, type Block, type Results, type StatBlock } from "./spec";

const BlockChart = dynamic(() => import("./block-chart").then((module) => module.BlockChart), {
  loading: () => <ViewLoading />,
});

/*
 * Renders a block specification (see `spec.ts`) against catalog results: stats side by side in one
 * row, then charts, tables and text in the order the specification gives. A block whose result is
 * not `ok` shows the refusal or the error in place; the other blocks still render.
 *
 * - `layout` sizes charts and stats for the surface (a card, an answer) and may hide tables.
 * - `onRetry` re-runs the reads when a block's result is `error`.
 * - `deniedDetail` is the sentence a refusal adds about the data (the chat says nothing reached
 *   the assistant).
 */

export type BlockLayout = { chart?: ChartSize; stat?: StatSize; tables?: boolean };

export type RenderBlocksProps = {
  blocks: readonly Block[];
  results: Results;
  layout?: BlockLayout | undefined;
  onRetry?: (() => void) | undefined;
  deniedDetail?: string | undefined;
  className?: string | undefined;
};

function OneBlock({
  block,
  results,
  layout,
  onRetry,
  deniedDetail,
}: {
  block: Exclude<Block, { type: "stat" }>;
  results: Results;
  layout: BlockLayout;
  onRetry?: (() => void) | undefined;
  deniedDetail?: string | undefined;
}): ReactElement | null {
  if (block.type === "text")
    return <p className="text-body text-foreground [overflow-wrap:anywhere]">{block.text}</p>;
  const result = resultOf(results, block.result);
  if (result.status !== "ok")
    return <ResultRefusal deniedDetail={deniedDetail} onRetry={onRetry} result={result} />;
  if (block.type === "chart")
    return (
      <div className="grid min-w-0 grid-cols-1 gap-2">
        {block.title ? (
          <h4 className="text-control font-semibold text-heading">{block.title}</h4>
        ) : null}
        <BlockChart
          block={block}
          columns={result.columns}
          rows={filterRows(result.rows, block.where)}
          size={layout.chart}
        />
      </div>
    );
  if (layout.tables === false) return null;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2">
      {block.title ? (
        <h4 className="text-control font-semibold text-heading">{block.title}</h4>
      ) : null}
      <BlockTable
        block={block}
        columns={result.columns}
        rows={filterRows(result.rows, block.where)}
      />
    </div>
  );
}

/** Stats whose result was refused are dropped from the row; the refusal shows once, below. */
function refusedStats(blocks: readonly Block[], results: Results): Set<string> {
  const refused = new Set<string>();
  for (const block of blocks)
    if (block.type === "stat" && resultOf(results, block.result).status !== "ok")
      refused.add(block.result);
  return refused;
}

export function RenderBlocks({
  blocks,
  results,
  layout = {},
  onRetry,
  deniedDetail,
  className,
}: RenderBlocksProps): ReactElement {
  const refused = refusedStats(blocks, results);
  const stats = blocks.filter(
    (block): block is StatBlock => block.type === "stat" && !refused.has(block.result),
  );
  const rest = blocks.filter((block) => block.type !== "stat");
  const restResults = new Set(
    rest.flatMap((block) => (block.type === "text" ? [] : [block.result])),
  );
  // A refused stat whose result no chart or table names still needs its refusal shown.
  const orphanRefusals = [...refused].filter((id) => !restResults.has(id));
  return (
    <div className={cn("grid min-w-0 grid-cols-1 gap-4", motion.stagger, className)}>
      {stats.length > 0 ? (
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          {stats.map((block) => (
            <BlockStat
              block={block}
              key={`${block.result}-${block.column}-${block.label}`}
              results={results}
              size={layout.stat}
            />
          ))}
        </div>
      ) : null}
      {orphanRefusals.map((id) => {
        const result = resultOf(results, id);
        return result.status === "ok" ? null : (
          <ResultRefusal deniedDetail={deniedDetail} key={id} onRetry={onRetry} result={result} />
        );
      })}
      {rest.map((block, index) => (
        <OneBlock
          block={block}
          deniedDetail={deniedDetail}
          key={`${block.type}-${index}`}
          layout={layout}
          onRetry={onRetry}
          results={results}
        />
      ))}
    </div>
  );
}
