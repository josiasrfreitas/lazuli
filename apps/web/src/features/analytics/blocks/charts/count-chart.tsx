"use client";

import type { ReactElement } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import copyPt from "../../../../i18n/pt";
import { drawIn, useChartMotion } from "../../../catalog-blocks/use-motion";
import styles from "../blocks.module.css";

/*
 * A count or a share over time, from zero. A period without a value breaks the line, because
 * nothing measured is not zero; the period in progress is an open dot the line never reaches.
 */

export type CountRow = {
  key: string;
  /** The period in the tooltip and in the table. */
  name: string;
  closed: number | null;
  partial: number | null;
  /** Said beside the period: how far it goes, or what the value rests on. */
  detail?: string | undefined;
  /** Said in the place of a value the period does not have. */
  missing?: string | undefined;
};

type CountChartProps = {
  rows: readonly CountRow[];
  label: string;
  /** What is counted, heading of the value. */
  value: string;
  period: string;
  format: (value: number) => string;
  tick: (key: string) => string;
  /** The axis' end, where the value has one. */
  max?: number;
};

const COLOR = "var(--chart-received)";
const CARD = "var(--card)";
const FONT_SIZE = 12;
const AXIS_WIDTH = 44;
const TICKS = 4;
const MIN_TICK_GAP = 8;
const LINE_WIDTH = 2.5;
const DOT = 3;
const OPEN_DOT = 5;
const ACTIVE_DOT = 5.5;
const tickStyle = { fill: "var(--muted-foreground)", fontSize: FONT_SIZE };

const shown = (row: CountRow, format: (value: number) => string): string => {
  const value = row.closed ?? row.partial;
  return value === null ? (row.missing ?? copyPt.noData) : format(value);
};

function CountTooltip({
  row,
  value,
  format,
}: Pick<CountChartProps, "value" | "format"> & { row: CountRow }): ReactElement {
  return (
    <div className={styles.tooltip}>
      <strong>{row.name}</strong>
      {row.detail ? <span className={styles.tooltipNote}>{row.detail}</span> : null}
      <dl>
        <div data-lead="">
          <dt>{value}</dt>
          <dd>{shown(row, format)}</dd>
        </div>
      </dl>
    </div>
  );
}

/** The same numbers for who does not see the drawing. */
function CountTable({ rows, label, value, period, format }: CountChartProps): ReactElement {
  return (
    <table className={styles.srOnly}>
      <caption>{label}</caption>
      <thead>
        <tr>
          <th scope="col">{period}</th>
          <th scope="col">{value}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <th scope="row">{row.name}</th>
            <td>{shown(row, format)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function CountChart(props: CountChartProps): ReactElement {
  const { rows, value, format, tick, max } = props;
  const motion = drawIn(useChartMotion());
  return (
    <>
      <div aria-hidden="true" className={styles.plot}>
        <ResponsiveContainer height="100%" minWidth={0} width="100%">
          <LineChart data={[...rows]} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
            <XAxis
              axisLine={false}
              dataKey="key"
              interval="equidistantPreserveStart"
              minTickGap={MIN_TICK_GAP}
              padding={{ left: 12, right: 12 }}
              tick={tickStyle}
              tickFormatter={tick}
              tickLine={false}
            />
            <YAxis
              allowDecimals={false}
              axisLine={false}
              domain={[0, max ?? "auto"]}
              tick={tickStyle}
              tickCount={TICKS}
              tickFormatter={format}
              tickLine={false}
              width={AXIS_WIDTH}
            />
            <Tooltip
              content={({ active, label: key }) => {
                const row = rows.find((entry) => entry.key === key);
                return active && row ? (
                  <CountTooltip format={format} row={row} value={value} />
                ) : null;
              }}
              cursor={{ stroke: "var(--border-strong)" }}
              isAnimationActive={false}
            />
            <Line
              {...motion}
              activeDot={{ ["r"]: ACTIVE_DOT, fill: COLOR, stroke: CARD, strokeWidth: 2 }}
              dataKey="closed"
              dot={{ ["r"]: DOT, fill: COLOR, strokeWidth: 0 }}
              stroke={COLOR}
              strokeLinecap="round"
              strokeWidth={LINE_WIDTH}
              type="linear"
            />
            <Line
              {...motion}
              activeDot={{ ["r"]: ACTIVE_DOT, fill: CARD, stroke: COLOR, strokeWidth: 2.5 }}
              dataKey="partial"
              dot={{ ["r"]: OPEN_DOT, fill: CARD, stroke: COLOR, strokeWidth: 2.5 }}
              stroke={COLOR}
              strokeWidth={0}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <CountTable {...props} />
    </>
  );
}
