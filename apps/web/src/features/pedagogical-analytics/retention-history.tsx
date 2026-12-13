import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import {
  Bar,
  Cell,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TOOLTIP_STYLE } from "../finance-analytics/chart-shared";
import { PERCENT_SCALE, numberLabel, percentage, periodLabel, rate } from "./model";
import type { Retention } from "./model";
import styles from "./pedagogical.module.css";

const axis = {
  axisLine: false,
  tickLine: false,
  tick: { fill: "var(--muted-foreground)", fontSize: 12 },
};
type Metric = "count" | "exitRate" | "renewal";
const labels = { count: copyPt.exits, exitRate: copyPt.outputRate, renewal: copyPt.renewalFee };

const BAR_RADIUS = 4;
const chartMotion = {
  isAnimationActive: "auto",
  animationDuration: 180,
  animationBegin: 0,
} as const;
const INACTIVE_OPACITY = 0.55;
type HistoryProps = {
  rows: Retention[];
  selected: string;
  select: (id: string) => void;
  maximum: number;
  renewal?: boolean;
  rateMaximum?: number;
};
export function History({
  rows,
  selected,
  select,
  maximum,
  renewal = false,
  rateMaximum = PERCENT_SCALE,
}: HistoryProps): ReactElement {
  const metrics: Metric[] = renewal ? ["renewal"] : ["count", "exitRate"];
  return (
    <div className={styles.history}>
      {metrics.map((metric) => (
        <HistoryFigure
          key={metric}
          rows={rows}
          metric={metric}
          selected={selected}
          select={select}
          maximum={metric === "count" ? maximum : rateMaximum}
        />
      ))}
      <HistoryPoints rows={rows} selected={selected} select={select} renewal={renewal} />
    </div>
  );
}
function changeFromPrevious(row: Retention, previous?: Retention): string | null {
  if (!previous?.base || !row.base) return null;
  const diff = rate(row.exited, row.base)! - rate(previous.exited, previous.base)!;
  return `${diff > 0 ? "+" : ""}${numberLabel(diff)} p.p.`;
}
function HistoryPoints({
  rows,
  selected,
  select,
  renewal,
}: Pick<HistoryProps, "rows" | "selected" | "select" | "renewal">): ReactElement {
  return (
    <div className={styles.points} aria-label={copyPt.selectTransition}>
      {rows.map((row, index) => {
        const delta = changeFromPrevious(row, rows[index - 1]);
        return (
          <button
            key={row.id}
            aria-pressed={row.id === selected}
            onClick={() => select(row.id)}
            aria-label={`${periodLabel(row)} · ${renewal ? formatMessage(copyPt.formatOfRenewed, row.renewed, row.due) : formatMessage(copyPt.formatAcrossStudents, row.exited, row.exited === 1 ? copyPt.exit2 : copyPt.exits2, row.base)}`}
          >
            <span>{row.period}</span>
            <strong>
              {renewal ? percentage(row.renewed, row.due) : percentage(row.exited, row.base)}
            </strong>
            <span>
              {renewal
                ? formatMessage(copyPt.formatOf3, row.renewed, row.due)
                : formatMessage(copyPt.formatOf3, row.exited, row.base)}
            </span>
            {!renewal && delta !== null && <span>{delta}</span>}
          </button>
        );
      })}
    </div>
  );
}
function HistoryFigure({
  rows,
  selected,
  select,
  metric,
  maximum,
}: Omit<HistoryProps, "renewal" | "rateMaximum"> & { metric: Metric }): ReactElement {
  const points = rows.map((row) => ({
    ...row,
    count: row.base ? row.exited : null,
    exitRate: rate(row.exited, row.base),
    renewal: rate(row.renewed, row.due),
  }));
  return (
    <figure>
      <figcaption>
        {labels[metric]} · {metric === "count" ? "alunos" : "%"}
      </figcaption>
      <ResponsiveContainer width="100%" height={126} minWidth={0}>
        <ComposedChart
          data={points}
          accessibilityLayer
          onClick={(entry) => {
            const point = points[Number(entry.activeTooltipIndex ?? -1)];
            if (point) select(point.id);
          }}
        >
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 4" />
          <XAxis {...axis} dataKey="period" scale="band" minTickGap={12} />
          <YAxis
            {...axis}
            width={45}
            domain={[0, maximum]}
            allowDecimals={false}
            unit={metric === "count" ? "" : "%"}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(value) => [
              metric === "count" ? value : `${numberLabel(Number(value))}%`,
              labels[metric],
            ]}
          />
          {metric === "count" ? (
            <Bar
              dataKey="count"
              maxBarSize={38}
              radius={[BAR_RADIUS, BAR_RADIUS, 0, 0]}
              {...chartMotion}
            >
              {rows.map((row) => (
                <Cell
                  key={row.id}
                  fill="var(--analytics-exits)"
                  fillOpacity={selected === row.id ? 1 : INACTIVE_OPACITY}
                />
              ))}
            </Bar>
          ) : (
            <Line
              dataKey={metric}
              stroke={metric === "renewal" ? "var(--analytics-renewals)" : "var(--analytics-exits)"}
              strokeWidth={3}
              connectNulls={false}
              dot
              {...chartMotion}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </figure>
  );
}
