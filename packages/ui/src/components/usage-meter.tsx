import type { CSSProperties, ReactElement, ReactNode } from "react";

import { cva } from "class-variance-authority";

import { cn } from "../lib/utils";

/** From this share of the limit on, the meter warns that the limit is near. */
export const USAGE_METER_NEAR_FRACTION = 0.8;
const PERCENT = 100;

export type UsageMeterState = "normal" | "near" | "reached";

export function usageMeterState(fraction: number): UsageMeterState {
  if (fraction >= 1) return "reached";
  return fraction >= USAGE_METER_NEAR_FRACTION ? "near" : "normal";
}

const fillVariants = cva(
  [
    "h-full w-full origin-left scale-x-(--usage-meter-fraction) rounded-full",
    // Grows from empty to its value when it appears and glides when the value changes: only the
    // scale moves, so nothing around it shifts.
    "transition-[scale,background-color] duration-slow ease-standard starting:scale-x-0",
    "motion-reduce:transition-none",
  ],
  {
    variants: {
      state: {
        normal: "bg-primary",
        near: "bg-warning",
        reached: "bg-destructive",
      },
    },
  },
);

const statusVariants = cva("text-caption", {
  variants: {
    state: {
      normal: "text-muted-foreground",
      near: "text-warning",
      reached: "font-semibold text-destructive",
    },
  },
});

function pickLabel(
  labels: UsageMeterProps["stateLabels"],
  state: "near" | "reached",
): string | undefined {
  return state === "near" ? labels?.near : labels?.reached;
}

export type UsageMeterProps = {
  /** What is measured, such as "Semana". */
  label: string;
  /** Share of the limit used; 1 or more is the limit reached. Values over 1 draw a full bar. */
  fraction: number;
  /** When the meter renews, in plain language, such as "renova em 2 h 10 min". */
  resetLabel: ReactNode;
  /** Optional words for the near and reached states, shown before the reset. */
  stateLabels?: Partial<Record<UsageMeterState, string>>;
  /** Secondary lines under the bar, such as the amounts a developer sees. */
  detail?: ReactNode;
  className?: string;
};

/**
 * A limit meter: a label, a proportion bar and when it renews. Near the limit (from 80%) the bar
 * turns to the warning tone and at the limit to the blocking tone; it never uses the attention
 * gold. The proportion is the only figure it shows, so it can be given to anyone.
 */
export function UsageMeter({
  label,
  fraction,
  resetLabel,
  stateLabels,
  detail,
  className,
}: UsageMeterProps): ReactElement {
  const state = usageMeterState(fraction);
  const shown = Math.min(Math.max(fraction, 0), 1);
  const stateLabel = state === "normal" ? undefined : pickLabel(stateLabels, state);
  return (
    <div className={cn("grid gap-1.5", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-caption font-semibold text-foreground">{label}</span>
        <span className={statusVariants({ state })}>
          {stateLabel ? `${stateLabel} · ` : null}
          {resetLabel}
        </span>
      </div>
      <div
        aria-label={label}
        aria-valuemax={PERCENT}
        aria-valuemin={0}
        aria-valuenow={Math.round(shown * PERCENT)}
        className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
        role="meter"
      >
        <div
          className={fillVariants({ state })}
          style={{ "--usage-meter-fraction": shown } as CSSProperties}
        />
      </div>
      {detail ? <div className="text-caption text-muted-foreground">{detail}</div> : null}
    </div>
  );
}
