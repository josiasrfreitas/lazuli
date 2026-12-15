"use client";
import copyPt from "../i18n/pt.json";
import { type ReactElement } from "react";

import { cn } from "../lib/utils";
import { InlineSkeleton } from "./inline-skeleton";
import { tableCellSpacing, useTableDensity } from "./table";

// Placeholder bars are deliberately uneven so a loading table reads like rows
// of real data instead of a grid. The cycles are indexed, never random, so the
// server and client render the same markup.
const barWidths = ["w-40", "w-24", "w-20", "w-28", "w-16"];

/** Placeholder rows drawn when the caller does not choose a count. */
const defaultSkeletonRows = 3;

function skeletonBarWidth(column: number, numeric: boolean): string {
  if (numeric) {
    return "w-16";
  }

  return barWidths[column % barWidths.length] ?? "w-24";
}

export type TableSkeletonProps = {
  /** Number of placeholder cells per row; must match the header's columns. */
  columns: number;
  /**
   * Announced while the rows are placeholders. The bars themselves are hidden
   * from assistive technology, so this is the only thing read out.
   */
  label?: string;
  /** Text lines per row, when the real rows carry a caption under the first reading. */
  lines?: 1 | 2;
  /** Columns rendered as short, right-aligned bars, by zero-based index. */
  numericColumns?: number[];
  /** Placeholder rows to draw. Keep it close to the usual page size. */
  rows?: number;
};

/**
 * Animated placeholder rows for the loading state. It renders real `tr`/`td`
 * elements so the columns keep their widths and the table does not resize when
 * the data arrives.
 */
export function TableSkeleton({
  columns,
  label = copyPt.loadingTableData,
  lines = 1,
  numericColumns = [],
  rows = defaultSkeletonRows,
}: TableSkeletonProps): ReactElement {
  const spacing = tableCellSpacing[useTableDensity()];

  return (
    <>
      <tr className="sr-only" data-slot="table-skeleton-status">
        <td colSpan={columns} role="status">
          {label}
        </td>
      </tr>
      {Array.from({ length: rows }, (__, row) => (
        <tr
          className="border-b border-border-subtle teacher:border-border"
          data-slot="table-skeleton-row"
          key={`skeleton-row-${row}`}
        >
          {Array.from({ length: columns }, (__, column) => {
            const numeric = numericColumns.includes(column);

            return (
              <td
                aria-hidden="true"
                className={cn(spacing, "align-middle")}
                data-slot="table-skeleton-cell"
                key={`skeleton-cell-${column}`}
              >
                {lines === 2 && column === 0 ? (
                  <CaptionedReading />
                ) : (
                  <InlineSkeleton
                    className={cn(
                      "block max-w-full",
                      skeletonBarWidth(column, numeric),
                      numeric && "ml-auto",
                    )}
                  />
                )}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

/** Same line boxes as a reading with its caption, so the row keeps its height. */
function CaptionedReading(): ReactElement {
  return (
    <div className="grid gap-1">
      <span>
        <InlineSkeleton className="w-32 max-w-full" />
      </span>
      <span className="text-caption">
        <InlineSkeleton className="w-20 max-w-full" />
      </span>
    </div>
  );
}
