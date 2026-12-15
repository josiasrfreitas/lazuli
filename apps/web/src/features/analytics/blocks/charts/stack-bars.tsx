"use client";

import { cn } from "@lazuli/ui/lib/utils";
import Link from "next/link";
import type { ReactElement } from "react";

import motion from "../../../catalog-blocks/motion.module.css";
import { useTweenedNumber } from "../../../catalog-blocks/use-motion";
import styles from "../blocks.module.css";
import type { BarTone } from "./rank-bars";

/*
 * One bar split into the parts of a whole: the headline of a block (`size="lead"`) or one row per
 * group. Every row fills the width in its own proportion and says its amounts in words, so a small
 * group reads as well as a large one.
 */

export type Segment = { key: string; label: string; value: number; tone: BarTone };

const FULL = 100;

function Part({ segment, from, to }: { segment: Segment; from: number; to: number }): ReactElement {
  const start = useTweenedNumber(from);
  const end = useTweenedNumber(to);
  return (
    <rect
      className={styles[`tone-${segment.tone}`]}
      height="100%"
      width={`${Math.max(end - start, 0)}%`}
      x={`${start}%`}
    >
      <title>{`${segment.label}: ${segment.value.toLocaleString("pt-BR")}`}</title>
    </rect>
  );
}

export function StackBar({
  segments,
  size = "row",
  max,
}: {
  segments: readonly Segment[];
  size?: "lead" | "row";
  /** What a full bar is worth; the bar's own total otherwise. */
  max?: number | undefined;
}): ReactElement {
  const total = max ?? segments.reduce((sum, segment) => sum + segment.value, 0);
  const ends = segments.map((segment, index) => {
    const before = segments.slice(0, index).reduce((sum, part) => sum + part.value, 0);
    return ((before + segment.value) / Math.max(total, 1)) * FULL;
  });
  return (
    <svg aria-hidden="true" className={styles.stack} data-size={size}>
      {segments.map((segment, index) => (
        <Part
          from={index === 0 ? 0 : ends[index - 1]!}
          key={segment.key}
          segment={segment}
          to={ends[index]!}
        />
      ))}
    </svg>
  );
}

export type StackRow = {
  key: string;
  label: string;
  value: string;
  segments: Segment[];
  /** The list that holds the row. */
  href?: string | undefined;
};

export function StackRows({
  rows,
  label,
  max,
}: {
  rows: readonly StackRow[];
  label: string;
  /** Draws the rows on one scale, so a longer bar is a larger group. */
  max?: number;
}): ReactElement {
  return (
    <ul aria-label={label} className={cn(styles.ranks, motion.stagger)} data-flow="columns">
      {rows.map((row) => (
        <li key={row.key}>
          <div className={styles.rank}>
            <span className={styles.rankLabel} title={row.label}>
              {row.href ? <Link href={row.href}>{row.label}</Link> : row.label}
            </span>
            <span className={styles.stackValue}>{row.value}</span>
            <span className={styles.srOnly}>
              {row.segments
                .map((segment) => `${segment.label}: ${segment.value.toLocaleString("pt-BR")}`)
                .join(", ")}
            </span>
            <StackBar max={max} segments={row.segments} />
          </div>
        </li>
      ))}
    </ul>
  );
}
