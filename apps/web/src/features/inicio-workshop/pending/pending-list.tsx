import { cn } from "@lazuli/ui/lib/utils";
import Link from "next/link";
import type { ReactElement } from "react";

import {
  AREA_LABEL,
  pendingSummary,
  type PendingArea,
  type PendingLine,
} from "../fixtures/pending";
import motion from "../motion.module.css";
import styles from "./pending.module.css";

/*
 * The content of Pendências shared by the alternatives: lines by urgency or grouped by area, and a
 * one-line summary for the collapsed state. Each alternative decides where they live.
 */

const TONE_ORDER = { critical: 0, attention: 1, calm: 2 } as const;

function Line({ line }: { line: PendingLine }): ReactElement {
  return (
    <li>
      <Link className={styles.line} data-tone={line.tone} href={line.href}>
        <span className={styles.label}>{line.label}</span>
        <span className={styles.count}>{line.count}</span>
        <span className={styles.fact}>{line.fact}</span>
      </Link>
    </li>
  );
}

export function PendingList({ lines }: { lines: readonly PendingLine[] }): ReactElement {
  const ordered = lines.toSorted((left, right) => TONE_ORDER[left.tone] - TONE_ORDER[right.tone]);
  return (
    <ul aria-label="Pendências" className={cn(styles.list, motion.stagger)}>
      {ordered.map((line) => (
        <Line key={line.id} line={line} />
      ))}
    </ul>
  );
}

/** Lines grouped by area, in columns that fill the width (for wide placements). */
export function PendingByArea({ lines }: { lines: readonly PendingLine[] }): ReactElement {
  const areas = [...new Set(lines.map((line) => line.area))] as PendingArea[];
  return (
    <div className={cn(styles.columns, motion.stagger)}>
      {areas.map((area) => (
        <section aria-label={AREA_LABEL[area]} key={area}>
          <h3 className={styles.areaHeading}>{AREA_LABEL[area]}</h3>
          <PendingList lines={lines.filter((line) => line.area === area)} />
        </section>
      ))}
    </div>
  );
}

/** "2 urgentes · 11 pendências", with the gold dot while something needs attention now. */
export function PendingSummaryText({
  lines,
  compact = false,
}: {
  lines: readonly PendingLine[];
  compact?: boolean;
}): ReactElement {
  const summary = pendingSummary(lines);
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      {summary.urgent > 0 ? (
        <span aria-hidden="true" className={cn(styles.dot, motion.pulse)} />
      ) : null}
      <span className="truncate">
        {compact ? null : <span className="font-semibold text-foreground">Pendências</span>}
        {compact ? "" : " · "}
        {summary.urgent > 0 ? `${summary.urgent} pedem atenção agora · ` : ""}
        {summary.total} no total
      </span>
    </span>
  );
}

export { styles as pendingStyles };
