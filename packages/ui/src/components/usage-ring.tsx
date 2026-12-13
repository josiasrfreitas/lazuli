import type { CSSProperties, ReactElement } from "react";

import { cva } from "class-variance-authority";

import { cn } from "../lib/utils";
import { usageMeterState, type UsageMeterState } from "./usage-meter";

const PERCENT = 100;
const RADIUS = 8;

const arcVariants = cva("lz-usage-ring-arc", {
  variants: {
    state: {
      normal: "stroke-primary",
      near: "stroke-warning",
      reached: "stroke-destructive",
    },
  },
});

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
  className?: string;
};

/** The state the ring draws: the meter's three states, without "reached" for `neverBlocks`. */
export function usageRingState(fraction: number, neverBlocks = false): UsageMeterState {
  const state = usageMeterState(fraction);
  return neverBlocks && state === "reached" ? "near" : state;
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
  className,
}: UsageRingProps): ReactElement {
  const shown = Math.min(Math.max(fraction, 0), 1);
  const percent = Math.round(shown * PERCENT);
  return (
    <svg
      aria-label={label}
      aria-valuemax={PERCENT}
      aria-valuemin={0}
      aria-valuenow={percent}
      className={cn("lz-usage-ring size-4 shrink-0", className)}
      role="meter"
      viewBox="0 0 20 20"
    >
      <g transform="rotate(-90 10 10)">
        <circle
          className="stroke-border-strong"
          cx="10"
          cy="10"
          fill="none"
          r={RADIUS}
          strokeWidth="3"
        />
        <circle
          className={arcVariants({ state: usageRingState(fraction, neverBlocks) })}
          cx="10"
          cy="10"
          fill="none"
          pathLength={PERCENT}
          r={RADIUS}
          strokeLinecap={percent === 0 ? "butt" : "round"}
          strokeWidth="3"
          style={{ "--lz-usage-ring-percent": percent } as CSSProperties}
        />
      </g>
    </svg>
  );
}
