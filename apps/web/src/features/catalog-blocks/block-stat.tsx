"use client";

import copyPt from "../../i18n/pt";
import { cn } from "@lazuli/ui/lib/utils";
import type { ReactElement } from "react";

import { useTweenedNumber } from "./use-motion";
import { formatValue } from "./format";
import {
  filterRows,
  statValue,
  type ResultColumn,
  type Results,
  type Row,
  type StatBlock,
} from "./spec";

/*
 * The stat block: one number computed from the rows, counted up when it appears and gliding to each
 * new value, except money, which is shown as is; an optional comparison computed the same way, stated in words.
 */

function typeOf(columns: readonly ResultColumn[], name: string): ResultColumn["type"] {
  return columns.find((column) => column.name === name)?.type ?? "number";
}

function okRows(results: Results, id: string): { rows: Row[]; columns: ResultColumn[] } {
  const result = results[id];
  return result?.status === "ok"
    ? { rows: result.rows, columns: result.columns }
    : { rows: [], columns: [] };
}

export type StatSize = "sm" | "md" | "lg";

const VALUE_SIZE: Record<StatSize, string> = {
  sm: "text-(length:--lz-text-h3)",
  md: "text-(length:--lz-text-h2)",
  lg: "text-(length:--lz-text-display)",
};

/** The value a stat is compared with, when it has a comparison. */
function referenceOf(input: { block: StatBlock; results: Results }): number | null {
  const { comparison } = input.block;
  if (!comparison) return null;
  const other = okRows(input.results, comparison.result);
  return statValue({
    rows: filterRows(other.rows, comparison.where),
    column: comparison.column,
    aggregate: comparison.aggregate,
  });
}

/** Money is never shown mid-glide: every step would read as a real amount. */
function useShownValue(value: number, type: ResultColumn["type"]): number {
  const gliding = useTweenedNumber(value);
  return type === "money" ? value : gliding;
}

export function BlockStat({
  block,
  results,
  size = "md",
}: {
  block: StatBlock;
  results: Results;
  size?: StatSize | undefined;
}): ReactElement {
  const own = okRows(results, block.result);
  const type = typeOf(own.columns, block.column);
  const value = statValue({
    rows: filterRows(own.rows, block.where),
    column: block.column,
    aggregate: block.aggregate,
  });
  const shown = useShownValue(value ?? 0, type);
  const { comparison } = block;
  const other = comparison ? okRows(results, comparison.result) : null;
  const reference = referenceOf({ block, results });
  return (
    <div className="grid min-w-0 content-start gap-1">
      <p className="text-caption text-muted-foreground">{block.label}</p>
      <p
        className={cn(
          "font-display leading-none font-medium text-heading tabular-nums",
          VALUE_SIZE[size],
        )}
      >
        {value === null ? "—" : formatValue({ value: shown, type })}
      </p>
      {comparison && reference !== null ? (
        <p className="text-caption text-muted-foreground">
          <Comparison
            reference={reference}
            type={typeOf(other?.columns ?? [], comparison.column)}
            value={value}
          />{" "}
          {comparison.label}
        </p>
      ) : null}
    </div>
  );
}

const PERCENT = 100;

/** "6,8% · 1,9 p.p. abaixo da" or "92,6% do", depending on how the two values relate. */
function Comparison({
  value,
  reference,
  type,
}: {
  value: number | null;
  reference: number;
  type: ResultColumn["type"];
}): ReactElement {
  if (value === null) return <span>—</span>;
  if (type === "percent") {
    const delta = value - reference;
    const words = delta <= 0 ? copyPt.analyticsBelow : copyPt.analyticsAbove;
    return (
      <span className="font-semibold text-foreground">
        {formatValue({ value: Math.abs(delta), type: "number" })} {copyPt.analyticsPercentagePoints}{" "}
        {words}
      </span>
    );
  }
  const share = reference === 0 ? 0 : (value / reference) * PERCENT;
  return (
    <span className="font-semibold text-foreground">
      {formatValue({ value: share, type: "percent" })}
    </span>
  );
}
