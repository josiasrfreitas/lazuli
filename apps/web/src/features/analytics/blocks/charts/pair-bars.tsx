"use client";

import { cn } from "@lazuli/ui/lib/utils";
import Link from "next/link";
import type { ReactElement } from "react";

import motion from "../../../catalog-blocks/motion.module.css";
import { useTweenedNumber } from "../../../catalog-blocks/use-motion";
import styles from "../blocks.module.css";
import type { BarTone } from "./rank-bars";

/*
 * Two amounts of one group on one scale, one thin bar above the other: who waits and the seats
 * there are. The numbers stand in two columns under their names, so the pair reads without colour.
 */

type Side = { label: string; tone: BarTone };
export type PairRow = {
  key: string;
  label: string;
  first: number;
  second: number;
  href?: string | undefined;
};

const FULL = 100;
const count = (value: number): string => value.toLocaleString("pt-BR");

function Bar({ value, max, tone }: { value: number; max: number; tone: BarTone }): ReactElement {
  const width = useTweenedNumber(max > 0 ? (value / max) * FULL : 0);
  return (
    <svg aria-hidden="true" className={styles.pairBar}>
      <rect
        className={styles[`tone-${tone}`]}
        height="100%"
        rx="3"
        width={`${Math.max(width, 0)}%`}
      />
    </svg>
  );
}

export function PairBars({
  rows,
  sides,
  label,
}: {
  rows: readonly PairRow[];
  sides: readonly [Side, Side];
  label: string;
}): ReactElement {
  const max = Math.max(...rows.flatMap((row) => [row.first, row.second]), 0);
  const [first, second] = sides;
  return (
    <div className={styles.pairs}>
      <div aria-hidden="true" className={styles.pairHead}>
        {sides.map((side) => (
          <span key={side.label}>
            <i data-tone={side.tone} />
            {side.label}
          </span>
        ))}
      </div>
      <ul aria-label={label} className={cn(styles.ranks, motion.stagger)}>
        {rows.map((row) => {
          const body = (
            <>
              <span className={styles.rankLabel} title={row.label}>
                {row.label}
              </span>
              <span className={styles.pairBars}>
                <Bar max={max} tone={first.tone} value={row.first} />
                <Bar max={max} tone={second.tone} value={row.second} />
              </span>
              <span className={styles.pairValue} data-zero={row.first === 0}>
                <span className={styles.srOnly}>{first.label}: </span>
                {count(row.first)}
              </span>
              <span className={styles.pairValue} data-zero={row.second === 0}>
                <span className={styles.srOnly}>{second.label}: </span>
                {count(row.second)}
              </span>
            </>
          );
          return (
            <li key={row.key}>
              {row.href ? (
                <Link className={styles.pair} href={row.href}>
                  {body}
                </Link>
              ) : (
                <div className={styles.pair}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
