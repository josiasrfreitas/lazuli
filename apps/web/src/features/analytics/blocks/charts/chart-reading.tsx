import type { ReactElement } from "react";

import styles from "../blocks.module.css";

/** What a chart says about the point being read: its name, then each value beside its color. */

export type ReadingRow = { label: string; value: string; color?: string | undefined };

export function Swatch({ color }: { color: string }): ReactElement {
  return (
    <svg aria-hidden="true" height="8" width="8">
      <circle cx="4" cy="4" fill={color} r="4" />
    </svg>
  );
}

export function ChartReading({
  title,
  rows,
}: {
  /** Left out when the row names the point by itself. */
  title?: string | undefined;
  rows: readonly ReadingRow[];
}): ReactElement {
  return (
    <div className={styles.tooltip}>
      {title ? <strong>{title}</strong> : null}
      <dl>
        {rows.map((row) => (
          <div key={row.label}>
            <dt className={styles.readingName}>
              {row.color ? <Swatch color={row.color} /> : null}
              {row.label}
            </dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
