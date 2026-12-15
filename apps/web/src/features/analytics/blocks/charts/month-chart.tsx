"use client";

import type { ReactElement } from "react";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import copyPt from "../../../../i18n/pt";
import { formatMessage } from "../../../../i18n/format-message";
import { drawIn, useChartMotion } from "../../../catalog-blocks/use-motion";
import { axisMoney, axisMonth, axisMonthYear, dayMonth, monthYear, reais } from "../format";
import styles from "../blocks.module.css";
import { balanceTicks } from "../money-model";

/*
 * Money by month. The closed months and the month in progress are two series: a line stops at the
 * last closed month and the current one is an open dot, a column is drawn pale. The dashed line is
 * what falls due in each month, on the same axis.
 */

export type MonthRow = {
  month: string;
  closed: number | null;
  partial: number | null;
  /** What falls due in the month; absent on the result chart. */
  due?: number | undefined;
  /** What went out in the month, drawn as a column behind the line. */
  spentClosed?: number | null | undefined;
  spentPartial?: number | null | undefined;
  /** Extra lines of the tooltip and the table, already in words. */
  details?: readonly { label: string; cents: number }[] | undefined;
  /** Said in the place of an amount when the month has none. */
  missing?: string | undefined;
};

type Labels = { value: string; due?: string | undefined };
type MonthChartProps = {
  rows: MonthRow[];
  today: string;
  labels: Labels;
  shape: "line" | "columns" | "balance";
  tone: "received" | "spent";
  label: string;
  /** Draws `spentClosed` and `spentPartial` behind the line. */
  withSpent?: boolean;
};

const COLOR = { received: "var(--chart-received)", spent: "var(--chart-2)" } as const;
const CARD = "var(--card)";
const NEUTRAL = "var(--muted-foreground)";
const NEGATIVE = "var(--destructive)";
const FONT_SIZE = 12;
const AXIS_WIDTH = 56;
const TICKS = 4;
/** Past a year the same month comes twice, so every tick says its year. */
const YEAR_MONTHS = 12;
const MIN_TICK_GAP = 6;
const LINE_WIDTH = 2.5;
const DOT = 3;
const OPEN_DOT = 5;
const ACTIVE_DOT = 5.5;
const MAX_COLUMN = 24;
const CORNER = 4;
const PALE = 0.4;
const OUTLINE = 0.12;
const CURSOR_OPACITY = 0.5;
const tickStyle = { fill: "var(--muted-foreground)", fontSize: FONT_SIZE };

function MonthTooltip({
  row,
  today,
  labels,
}: {
  row: MonthRow;
  today: string;
  labels: Labels;
}): ReactElement {
  const value = row.closed ?? row.partial;
  return (
    <div className={styles.tooltip}>
      <strong>{monthYear(row.month)}</strong>
      {row.partial === null ? null : (
        <span className={styles.tooltipNote}>
          {formatMessage(copyPt.formatUntil2, dayMonth(today))}
        </span>
      )}
      <dl>
        <div data-lead="">
          <dt>{labels.value}</dt>
          <dd>{value === null ? (row.missing ?? copyPt.noData) : reais(value)}</dd>
        </div>
        {row.due === undefined || !labels.due ? null : (
          <div>
            <dt>{labels.due}</dt>
            <dd>{reais(row.due)}</dd>
          </div>
        )}
        {row.details?.map((detail) => (
          <div key={detail.label}>
            <dt>{detail.label}</dt>
            <dd>{reais(detail.cents)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The chart's numbers for assistive technology, the table twin of the drawing. */
function MonthTable({
  rows,
  labels,
  label,
}: Omit<MonthChartProps, "tone" | "shape">): ReactElement {
  return (
    <table className={styles.srOnly}>
      <caption>{label}</caption>
      <thead>
        <tr>
          <th scope="col">{copyPt.month}</th>
          <th scope="col">{labels.value}</th>
          {labels.due ? <th scope="col">{labels.due}</th> : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const value = row.closed ?? row.partial;
          return (
            <tr key={row.month}>
              <th scope="row">{monthYear(row.month)}</th>
              <td>{value === null ? (row.missing ?? copyPt.noData) : reais(value)}</td>
              {labels.due ? <td>{reais(row.due ?? 0)}</td> : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

type Motion = ReturnType<typeof drawIn>;

function lineMarks(color: string, motion: Motion): ReactElement[] {
  return [
    <Line
      {...motion}
      activeDot={{ ["r"]: ACTIVE_DOT, fill: color, stroke: CARD, strokeWidth: 2 }}
      dataKey="closed"
      dot={{ ["r"]: DOT, fill: color, strokeWidth: 0 }}
      key="closed"
      stroke={color}
      strokeLinecap="round"
      strokeWidth={LINE_WIDTH}
      type="linear"
    />,
    <Line
      {...motion}
      activeDot={{ ["r"]: ACTIVE_DOT, fill: CARD, stroke: color, strokeWidth: 2.5 }}
      dataKey="partial"
      dot={{ ["r"]: OPEN_DOT, fill: CARD, stroke: color, strokeWidth: 2.5 }}
      key="partial"
      stroke={color}
      strokeWidth={0}
    />,
  ];
}

/** Columns of one colour, or the result's two: above zero and below it. */
function columnMarks(
  { rows, shape }: Pick<MonthChartProps, "rows" | "shape">,
  { color, motion }: { color: string; motion: Motion },
): ReactElement[] {
  // A month in progress pays its bills before it is paid: its balance is neither gain nor loss yet.
  const fill = (key: "closed" | "partial", value: number | null): string => {
    if (shape !== "balance") return color;
    if (key === "partial") return NEUTRAL;
    return (value ?? 0) < 0 ? NEGATIVE : color;
  };
  return (["closed", "partial"] as const).map((key) => (
    <Bar
      {...motion}
      dataKey={key}
      fill={color}
      key={key}
      maxBarSize={MAX_COLUMN}
      radius={[CORNER, CORNER, 0, 0]}
      stackId="month"
    >
      {rows.map((row) => (
        <Cell
          fill={fill(key, row[key])}
          fillOpacity={key === "partial" ? (shape === "balance" ? OUTLINE : PALE) : 1}
          key={row.month}
          stroke={key === "partial" ? fill(key, row[key]) : "none"}
        />
      ))}
    </Bar>
  ));
}

/** What went out, behind the line of what came in; the month in progress pale. */
function spentMarks(motion: Motion): ReactElement[] {
  return (["spentClosed", "spentPartial"] as const).map((key) => (
    <Bar
      {...motion}
      dataKey={key}
      fill={COLOR.spent}
      fillOpacity={key === "spentPartial" ? PALE : 1}
      key={key}
      maxBarSize={MAX_COLUMN}
      radius={[CORNER, CORNER, 0, 0]}
      stackId="spent"
      stroke={key === "spentPartial" ? COLOR.spent : "none"}
    />
  ));
}

/** What falls due, a thin dashed line behind what came in. */
function dueMark(motion: Motion): ReactElement {
  return (
    <Line
      {...motion}
      activeDot={false}
      dataKey="due"
      dot={false}
      stroke="var(--muted-foreground)"
      strokeDasharray="4 5"
      strokeWidth={1.5}
      type="linear"
    />
  );
}

type Scale = { domain: [number, number | "auto"]; ticks?: number[] };

/** Money from zero, or round marks on both sides of it when the amounts may be negative. */
function scaleOf({ shape, rows }: Pick<MonthChartProps, "shape" | "rows">): Scale {
  if (shape !== "balance") return { domain: [0, "auto"] };
  const ticks = balanceTicks(rows.map((row) => row.closed ?? row.partial ?? 0));
  return { domain: [ticks[0]!, ticks.at(-1)!], ticks };
}

const LINE_CURSOR = { stroke: "var(--border-strong)" };
const COLUMN_CURSOR = { fill: "var(--muted)", fillOpacity: CURSOR_OPACITY };

/** A line alone stands off the edges; columns already have their own room. */
const LINE_PADDING = { left: 12, right: 12 };
const COLUMN_PADDING = { left: 0, right: 0 };

export function MonthChart(props: MonthChartProps): ReactElement {
  const { rows, today, labels, shape, tone, label, withSpent } = props;
  const motion = drawIn(useChartMotion());
  const color = COLOR[tone];
  return (
    <>
      <div aria-hidden="true" className={styles.plot}>
        <ResponsiveContainer height="100%" minWidth={0} width="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
            <XAxis
              axisLine={false}
              dataKey="month"
              interval="equidistantPreserveStart"
              minTickGap={MIN_TICK_GAP}
              padding={shape === "line" && !withSpent ? LINE_PADDING : COLUMN_PADDING}
              tick={tickStyle}
              tickFormatter={rows.length > YEAR_MONTHS ? axisMonthYear : axisMonth}
              tickLine={false}
            />
            <YAxis
              axisLine={false}
              {...scaleOf({ shape, rows })}
              tick={tickStyle}
              tickCount={TICKS}
              tickFormatter={axisMoney}
              tickLine={false}
              width={AXIS_WIDTH}
            />
            <Tooltip
              content={({ active, label: month }) => {
                const row = rows.find((entry) => entry.month === month);
                return active && row ? (
                  <MonthTooltip labels={labels} row={row} today={today} />
                ) : null;
              }}
              cursor={shape === "line" ? LINE_CURSOR : COLUMN_CURSOR}
              isAnimationActive={false}
            />
            {shape === "balance" ? <ReferenceLine stroke="var(--border-strong)" y={0} /> : null}
            {shape === "line" ? null : columnMarks({ rows, shape }, { color, motion })}
            {withSpent ? spentMarks(motion) : null}
            {labels.due ? dueMark(motion) : null}
            {shape === "line" ? lineMarks(color, motion) : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <MonthTable label={label} labels={labels} rows={rows} today={today} />
    </>
  );
}
