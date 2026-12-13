"use client";

import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import motion from "../motion.module.css";
import { BlockChart, type ChartSize } from "./block-chart";
import { BlockStat, type StatSize } from "./block-stat";
import { BlockTable } from "./block-table";
import { ResultRefusal } from "./result-states";
import { filterRows, resultOf, type Block, type Results } from "./spec";

/*
 * Renders a block specification: stats side by side in one row, then charts, tables and text in
 * the order the specification gives. A block whose result was refused shows the refusal in place.
 */

export type BlockLayout = { chart?: ChartSize; stat?: StatSize; tables?: boolean };

function OneBlock({
  block,
  results,
  layout,
}: {
  block: Exclude<Block, { type: "stat" }>;
  results: Results;
  layout: BlockLayout;
}): ReactElement | null {
  if (block.type === "text") return <p className="text-body text-foreground">{block.text}</p>;
  const result = resultOf(results, block.result);
  if (result.status !== "ok") return <ResultRefusal result={result} />;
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
      <BlockTable block={block} columns={result.columns} rows={result.rows} />
    </div>
  );
}

export function RenderBlocks({
  blocks,
  results,
  layout = {},
  className,
}: {
  blocks: readonly Block[];
  results: Results;
  layout?: BlockLayout | undefined;
  className?: string;
}): ReactElement {
  const stats = blocks.filter((block) => block.type === "stat");
  const rest = blocks.filter((block) => block.type !== "stat");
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
      {rest.map((block, index) => (
        <OneBlock block={block} key={`${block.type}-${index}`} layout={layout} results={results} />
      ))}
    </div>
  );
}
