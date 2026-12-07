import type { ReactNode } from "react";
import styles from "./kit.module.css";

export type KitTone = "default" | "present" | "absent" | "warning" | "neutral";

/** A paper surface with a heading. `board` inverts it onto the blackboard green. */
export function Panel({
  title,
  description,
  action,
  tone = "default",
  children,
  className,
  labelledBy,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  tone?: "default" | "board";
  children?: ReactNode;
  className?: string;
  labelledBy?: string;
}): ReactNode {
  return (
    <section
      className={className ? `${styles.panel} ${className}` : styles.panel}
      data-tone={tone}
      aria-labelledby={labelledBy}
    >
      {(title || action) && (
        <header className={styles.panelHeader}>
          <div className="min-w-0">
            {title && (
              <h2 id={labelledBy} className={styles.panelTitle}>
                {title}
              </h2>
            )}
            {description && <p className={styles.panelDescription}>{description}</p>}
          </div>
          {action && <div className={styles.panelAction}>{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function MetricGrid({
  children,
  label,
}: {
  children: ReactNode;
  label?: string;
}): ReactNode {
  return (
    <dl className={styles.metrics} aria-label={label}>
      {children}
    </dl>
  );
}

/** One figure with its label. Values are pre-formatted by the caller. */
export function Metric({
  label,
  value,
  detail,
  tone = "default",
  flat = false,
  children,
}: {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  tone?: KitTone;
  flat?: boolean;
  children?: ReactNode;
}): ReactNode {
  return (
    <div className={styles.metric} data-tone={tone} data-flat={flat}>
      <dt className={styles.metricLabel}>{label}</dt>
      <dd className={styles.metricValue}>{value}</dd>
      {detail && <dd className={styles.metricDetail}>{detail}</dd>}
      {children}
    </div>
  );
}

/** Horizontal proportion bar. `ratio` is clamped to [0, 1]; the label names it for AT. */
export function RatioBar({
  ratio,
  label,
  tone = "default",
}: {
  ratio: number;
  label: string;
  tone?: KitTone;
}): ReactNode {
  const value = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
  return (
    <svg className={styles.bar} data-tone={tone} role="img" aria-label={label}>
      <rect className={styles.barTrack} x="0" y="0" width="100%" height="100%" rx="4" />
      {value > 0 && (
        <rect
          className={styles.barValue}
          x="0"
          y="0"
          width={`${Math.max(value * PERCENT, MIN_BAR_PERCENT).toFixed(2)}%`}
          height="100%"
          rx="4"
        />
      )}
    </svg>
  );
}

const PERCENT = 100;
/** Keeps a tiny non-zero value visible as a sliver. */
const MIN_BAR_PERCENT = 3;
const GOOD_RATIO = 0.85;
const LOW_RATIO = 0.75;

/** Tone for an attendance or grade ratio, shared by every teacher indicator. */
export function ratioTone(
  ratio: number | null | undefined,
  { good = GOOD_RATIO, low = LOW_RATIO } = {},
): KitTone {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return "neutral";
  if (ratio >= good) return "present";
  if (ratio < low) return "absent";
  return "warning";
}
