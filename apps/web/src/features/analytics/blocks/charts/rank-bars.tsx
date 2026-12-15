"use client";

import { cn } from "@lazuli/ui/lib/utils";
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";

import motion from "../../../catalog-blocks/motion.module.css";
import { useTweenedNumber } from "../../../catalog-blocks/use-motion";
import styles from "../blocks.module.css";

/*
 * Horizontal bars, one row each: name, amount and the bar under them. A row with `href` opens the
 * list that holds the same amount. Widths are SVG attributes, so they glide without inline styles.
 */

export type BarTone =
  | "received"
  | "spent"
  | "band1"
  | "band2"
  | "band3"
  | "band4"
  | "quiet"
  | "confirmed"
  | "pending";

export type RankRow = {
  key: string;
  label: string;
  /** A short second line: what the amount is made of. */
  detail?: string | undefined;
  /** The bar's length, in the unit every row shares. */
  size: number;
  value: string;
  tone: BarTone;
  href?: string | undefined;
};

const FULL = 100;

function Track({ size, max, tone }: { size: number; max: number; tone: BarTone }): ReactElement {
  const width = useTweenedNumber(max > 0 ? (size / max) * FULL : 0);
  return (
    <svg aria-hidden="true" className={styles.track}>
      <rect className={styles.trackRest} height="100%" rx="4" width="100%" />
      <rect
        className={styles[`tone-${tone}`]}
        height="100%"
        rx="4"
        width={`${Math.max(width, 0)}%`}
      />
    </svg>
  );
}

function RowBody({ row, max }: { row: RankRow; max: number }): ReactNode {
  return (
    <>
      <span className={styles.rankName}>
        <span className={styles.rankLabel} title={row.label}>
          {row.label}
        </span>
        {row.detail ? <small>{row.detail}</small> : null}
      </span>
      <strong className={styles.rankValue}>{row.value}</strong>
      <Track max={max} size={row.size} tone={row.tone} />
    </>
  );
}

export function RankBars({
  rows,
  label,
  max: end,
  flow,
}: {
  rows: readonly RankRow[];
  label: string;
  /** The size of a full bar, where the value has one; the largest row otherwise. */
  max?: number;
  /** Long lists use two columns where there is room. */
  flow?: "columns";
}): ReactElement {
  const max = end ?? Math.max(...rows.map((row) => row.size), 0);
  return (
    <ul aria-label={label} className={cn(styles.ranks, motion.stagger)} data-flow={flow}>
      {rows.map((row) => (
        <li key={row.key}>
          {row.href ? (
            <Link className={styles.rank} href={row.href}>
              <RowBody max={max} row={row} />
            </Link>
          ) : (
            <div className={styles.rank}>
              <RowBody max={max} row={row} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
