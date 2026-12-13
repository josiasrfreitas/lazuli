"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@lazuli/ui/components/tooltip";
import type { ReactElement } from "react";

import styles from "./usage-ring.module.css";

/*
 * The composer's usage ring (spike: `packages/ui/src/components/usage-ring.tsx`): no figure at rest;
 * hover or focus shows the share of the weekly allowance used. Money and tokens only for Dev.
 */

const PERCENT = 100;
const RADIUS = 8;
const NEAR = 0.8;

type RingState = "normal" | "near" | "reached";

function ringState(fraction: number): RingState {
  if (fraction >= 1) return "reached";
  return fraction >= NEAR ? "near" : "normal";
}

export function UsageRing({
  fraction,
  cost,
}: {
  fraction: number;
  cost: string | null;
}): ReactElement {
  const percent = Math.round(Math.min(Math.max(fraction, 0), 1) * PERCENT);
  const label = `Uso do chat: ${percent}% da cota desta semana`;
  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={label}
        className="grid size-control-sm shrink-0 place-items-center rounded-sm text-muted-foreground focus-visible:shadow-focus focus-visible:outline-none"
      >
        <svg aria-hidden="true" className={`${styles.ring} size-4`} viewBox="0 0 20 20">
          <g transform="rotate(-90 10 10)">
            <circle
              className={styles.track}
              cx="10"
              cy="10"
              fill="none"
              r={RADIUS}
              strokeWidth="3"
            />
            <circle
              className={styles.arc}
              cx="10"
              cy="10"
              data-state={ringState(fraction)}
              fill="none"
              pathLength={PERCENT}
              r={RADIUS}
              strokeDashoffset={PERCENT - percent}
              strokeLinecap={percent === 0 ? "butt" : "round"}
              strokeWidth="3"
            />
          </g>
        </svg>
      </TooltipTrigger>
      <TooltipContent side="top">
        <span className="grid gap-0.5">
          <span>
            <span className="font-semibold tabular-nums">{percent}%</span> da cota desta semana
          </span>
          {cost ? <span className="text-micro opacity-80">{cost}</span> : null}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}
