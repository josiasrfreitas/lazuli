"use client";

import type { ReactElement } from "react";

import { useTweenedNumber } from "../catalog-blocks/use-motion";
import styles from "./cards.module.css";

/*
 * Meters of the cards, in SVG so widths need no inline style. A width grows from zero when the
 * card appears and glides to each new value; under reduced motion it is set in one step.
 */

export type Tone = "info" | "success" | "warning" | "gold" | "danger" | "regular" | "ppt" | "muted";

export function toneClass(tone: Tone): string {
  return styles[`tone-${tone}`] ?? "";
}

const FULL = 100;

/** A share from 0 to 1 (clamped); `null` draws only the track. */
export function Meter({
  value,
  tone = "info",
  label,
}: {
  value: number | null;
  tone?: Tone;
  label?: string;
}): ReactElement {
  const width = useTweenedNumber(value === null ? 0 : Math.min(Math.max(value, 0), 1) * FULL);
  return (
    <svg
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={styles.meter}
      preserveAspectRatio="none"
      role={label ? "img" : undefined}
      viewBox="0 0 100 6"
    >
      <rect className={styles.track} height="6" width="100" />
      <rect className={toneClass(tone)} height="6" width={width} />
    </svg>
  );
}

export type Segment = { key: string; value: number; tone: Tone };

function SegmentRect({
  start,
  width,
  tone,
}: {
  start: number;
  width: number;
  tone: Tone;
}): ReactElement {
  const shownX = useTweenedNumber(start);
  const shownWidth = useTweenedNumber(width);
  return <rect className={toneClass(tone)} height="10" width={shownWidth} x={shownX} />;
}

/** Segments in proportion to their values; an all-zero split draws only the track. */
export function Split({ segments, label }: { segments: Segment[]; label: string }): ReactElement {
  const total = segments.reduce((sum, segment) => sum + Math.max(segment.value, 0), 0);
  let start = 0;
  return (
    <svg
      aria-label={label}
      className={styles.split}
      preserveAspectRatio="none"
      role="img"
      viewBox="0 0 100 10"
    >
      <rect className={styles.track} height="10" width="100" />
      {segments.map((segment) => {
        const width = total > 0 ? (Math.max(segment.value, 0) / total) * FULL : 0;
        const rect = (
          <SegmentRect key={segment.key} start={start} tone={segment.tone} width={width} />
        );
        start += width;
        return rect;
      })}
    </svg>
  );
}
