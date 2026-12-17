import type { CSSProperties, ReactElement } from "react";

import { cva } from "class-variance-authority";

import { cn } from "../lib/utils";
import { usageMeterState, type UsageMeterState } from "./usage-meter";

const PERCENT = 100;
/** One ring: 16px, in a 20-unit box. */
const SINGLE = { centre: 10, radius: 8, strokeWidth: 3 } as const;
/** Two rings: 22px at one unit a pixel, so the 1.75px between the tracks stays clear. */
const OUTER = { centre: 11, radius: 9.5, strokeWidth: 2.5 } as const;
const INNER = { centre: 11, radius: 5.25, strokeWidth: 2.5 } as const;

const arcVariants = cva("lz-usage-ring-arc", {
  variants: {
    state: { normal: "", near: "stroke-warning", reached: "stroke-destructive" },
    tone: { primary: "", alternate: "" },
  },
  compoundVariants: [
    { state: "normal", tone: "primary", class: "stroke-primary" },
    { state: "normal", tone: "alternate", class: "stroke-usage-alternate" },
  ],
});

const markVariants = cva(
  "inline-block size-2 shrink-0 rounded-full transition-colors duration-slow ease-standard motion-reduce:transition-none",
  {
    variants: {
      state: { normal: "", near: "bg-warning", reached: "bg-destructive" },
      tone: { primary: "", alternate: "" },
    },
    compoundVariants: [
      { state: "normal", tone: "primary", class: "bg-primary" },
      { state: "normal", tone: "alternate", class: "bg-usage-alternate" },
    ],
  },
);

/** Which of two rings this is; the near and reached tones win over it. */
export type UsageRingTone = "primary" | "alternate";

export type UsageRingProps = {
  /** Share of the limit used; 1 or more is the limit reached. */
  fraction: number;
  /** Text alternative with the value, such as "Uso do chat: 10% da semana". */
  label: string;
  /**
   * For someone the limit never blocks: the ring still fills, but stops at the near tone instead
   * of the blocking one.
   */
  neverBlocks?: boolean;
  tone?: UsageRingTone;
  className?: string;
};

/** The state the ring draws: the meter's three states, without "reached" for `neverBlocks`. */
export function usageRingState(fraction: number, neverBlocks = false): UsageMeterState {
  const state = usageMeterState(fraction);
  return neverBlocks && state === "reached" ? "near" : state;
}

function shownPercent(fraction: number): number {
  return Math.round(Math.min(Math.max(fraction, 0), 1) * PERCENT);
}

/** A track and its arc, which starts at the top and runs clockwise. */
function RingTrack({
  fraction,
  neverBlocks,
  tone,
  shape: { centre, radius, strokeWidth },
}: Required<Pick<UsageRingProps, "fraction" | "neverBlocks" | "tone">> & {
  shape: { centre: number; radius: number; strokeWidth: number };
}): ReactElement {
  const percent = shownPercent(fraction);
  const circle = { cx: centre, cy: centre, fill: "none", strokeWidth };
  return (
    <g transform={`rotate(-90 ${centre} ${centre})`}>
      <circle {...circle} className="stroke-border-strong" r={radius} />
      <circle
        {...circle}
        className={arcVariants({ state: usageRingState(fraction, neverBlocks), tone })}
        pathLength={PERCENT}
        r={radius}
        strokeLinecap={percent === 0 ? "butt" : "round"}
        style={{ "--lz-usage-ring-percent": percent } as CSSProperties}
      />
    </g>
  );
}

/**
 * A small circular usage meter for tight places such as a composer's toolbar: no figure at rest,
 * only the arc and its tone (warning from 80%, blocking at the limit; never the attention gold).
 * The bar meter (`UsageMeter`) is the version with words, for panels.
 */
export function UsageRing({
  fraction,
  label,
  neverBlocks = false,
  tone = "primary",
  className,
}: UsageRingProps): ReactElement {
  return (
    <svg
      aria-label={label}
      aria-valuemax={PERCENT}
      aria-valuemin={0}
      aria-valuenow={shownPercent(fraction)}
      className={cn("lz-usage-ring size-4 shrink-0", className)}
      role="meter"
      viewBox="0 0 20 20"
    >
      <RingTrack fraction={fraction} neverBlocks={neverBlocks} shape={SINGLE} tone={tone} />
    </svg>
  );
}

export type UsageRingPairProps = Pick<UsageRingProps, "neverBlocks" | "className"> & {
  /** Share of the limit on the outer ring, in the primary tone. */
  outer: number;
  /** Share of the limit on the inner ring, in the alternate tone. */
  inner: number;
  /** Text alternative with both values: an image, because a meter holds only one. */
  label: string;
};

/** Two usage rings, one inside the other. Each warns near and at its own limit. */
export function UsageRingPair({
  outer,
  inner,
  label,
  neverBlocks = false,
  className,
}: UsageRingPairProps): ReactElement {
  return (
    <svg
      aria-label={label}
      className={cn("lz-usage-ring size-5.5 shrink-0", className)}
      role="img"
      viewBox="0 0 22 22"
    >
      <RingTrack fraction={outer} neverBlocks={neverBlocks} shape={OUTER} tone="primary" />
      <RingTrack fraction={inner} neverBlocks={neverBlocks} shape={INNER} tone="alternate" />
    </svg>
  );
}

/** A dot in the colour a ring has now, to point at that ring from a line of text. */
export function UsageRingMark({
  fraction,
  neverBlocks = false,
  tone = "primary",
}: Pick<UsageRingProps, "fraction" | "neverBlocks" | "tone">): ReactElement {
  return (
    <span
      aria-hidden="true"
      className={markVariants({ state: usageRingState(fraction, neverBlocks), tone })}
    />
  );
}
