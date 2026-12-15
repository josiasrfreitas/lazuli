"use client";

import Link from "next/link";
import type { ReactElement } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";

import { TweenedValue } from "../../card-frame";
import { drawIn, useChartMotion } from "../../../catalog-blocks/use-motion";
import { people, share } from "../format";
import styles from "../blocks.module.css";

/** A ring of a few parts of one whole, the total in the middle and each part named beside it. */

export type Slice = {
  key: string;
  label: string;
  value: number;
  color: string;
  /** The list that holds the slice. */
  href?: string | undefined;
};

const GAP = 2;
const TOP = 90;
const TURN = 360;

export function Donut({
  slices,
  total,
  unit,
  label,
  format = people,
  size = "small",
}: {
  slices: readonly Slice[];
  total: number;
  unit: string;
  label: string;
  format?: (value: number) => string;
  size?: "small" | "large" | "stacked";
}): ReactElement {
  const motion = drawIn(useChartMotion());
  const drawn = slices.filter((slice) => slice.value > 0);
  return (
    <div className={styles.donut} data-size={size}>
      <div className={styles.ring}>
        <div aria-hidden="true" className={styles.ringPlot}>
          <ResponsiveContainer height="100%" minWidth={0} width="100%">
            <PieChart>
              <Pie
                {...motion}
                cx="50%"
                cy="50%"
                data={drawn}
                dataKey="value"
                endAngle={TOP - TURN}
                innerRadius="74%"
                nameKey="label"
                outerRadius="98%"
                paddingAngle={drawn.length > 1 ? GAP : 0}
                startAngle={TOP}
                stroke="none"
              >
                {drawn.map((slice) => (
                  <Cell fill={slice.color} key={slice.key} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
        </div>
        <p className={styles.ringTotal}>
          <strong>
            <TweenedValue format={format} value={total} />
          </strong>
          <span>{unit}</span>
        </p>
      </div>
      <dl aria-label={label} className={styles.slices}>
        {slices.map((slice) => (
          <div key={slice.key}>
            <dt>
              <svg aria-hidden="true" height="8" width="8">
                <circle cx="4" cy="4" fill={slice.color} r="4" />
              </svg>
              {slice.href ? <Link href={slice.href}>{slice.label}</Link> : slice.label}
            </dt>
            <dd>
              {format(slice.value)}
              <small>{share(total > 0 ? slice.value / total : 0)}</small>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
