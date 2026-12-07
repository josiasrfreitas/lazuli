"use client";
import type { ReactElement } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { RouterOutputs } from "@lazuli/api";
import { formatRate } from "./model";
import styles from "./dashboard.module.css";

type WeeklyRows = RouterOutputs["teacherWorkspace"]["weeklyAttendance"];
type Point = { week: string; label: string; rate: number | null; present: number; marked: number };

const WEEK_DAYS = 7;
const ISO_DATE_LENGTH = 10;
const ATTENTION_LINE = 0.75;
const CHART_HEIGHT = 190;
const AXIS = { fill: "var(--muted-foreground)", fontSize: 12 };
const TOOLTIP = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "0.625rem",
  color: "var(--foreground)",
  fontSize: 13,
};

export function weeklyPoints(rows: WeeklyRows, classId = ""): Point[] {
  const weeks = new Map<string, { present: number; marked: number }>();
  for (const row of rows) {
    if (classId && row.classId !== classId) continue;
    const week = weeks.get(row.week) ?? { present: 0, marked: 0 };
    week.present += row.present;
    week.marked += row.marked;
    weeks.set(row.week, week);
  }
  const ordered = [...weeks.keys()].toSorted();
  const first = ordered[0];
  const last = ordered.at(-1);
  if (!first || !last) return [];
  const points: Point[] = [];
  for (
    const day = new Date(`${first}T00:00:00Z`);
    day <= new Date(`${last}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + WEEK_DAYS)
  ) {
    const week = day.toISOString().slice(0, ISO_DATE_LENGTH);
    const totals = weeks.get(week) ?? { present: 0, marked: 0 };
    points.push({
      week,
      label: week.slice(5).split("-").toReversed().join("/"),
      rate: totals.marked ? totals.present / totals.marked : null,
      ...totals,
    });
  }
  return points;
}

/** Weekly attendance of the teacher's confirmed lessons, with the 75% attention line. */
export function AttendanceChart({
  rows,
  classId = "",
  label = "Frequência semanal",
}: {
  rows: WeeklyRows;
  classId?: string;
  label?: string;
}): ReactElement {
  const points = weeklyPoints(rows, classId);
  if (points.length === 0)
    return <p className={styles.quiet}>Nenhuma chamada confirmada neste período.</p>;
  const summary = points
    .filter((point) => point.rate !== null)
    .map((point) => `${point.label}: ${formatRate(point.rate)}`)
    .join("; ");
  return (
    <figure className={styles.chart} aria-label={`${label}. ${summary}`}>
      <ResponsiveContainer width="100%" minWidth={0} height={CHART_HEIGHT}>
        <LineChart data={points} margin={{ top: 10, right: 12, bottom: 0, left: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
          <XAxis
            dataKey="label"
            tick={AXIS}
            tickLine={false}
            axisLine={false}
            interval="preserveStartEnd"
            minTickGap={16}
          />
          <YAxis
            domain={[0, 1]}
            ticks={[0.25, 0.5, ATTENTION_LINE, 1]}
            tickFormatter={(value: number) => formatRate(value)}
            tick={AXIS}
            tickLine={false}
            axisLine={false}
            width={52}
          />
          <ReferenceLine
            y={ATTENTION_LINE}
            stroke="var(--mark-absent)"
            strokeDasharray="4 4"
            strokeOpacity={0.7}
          />
          <Tooltip
            contentStyle={TOOLTIP}
            cursor={{ stroke: "var(--border-strong)" }}
            formatter={(value, _name, item) => [
              `${formatRate(typeof value === "number" ? value : null)} · ${(item.payload as Point).present} de ${(item.payload as Point).marked}`,
              "Frequência",
            ]}
            labelFormatter={(value) => `Semana de ${String(value)}`}
          />
          <Line
            type="monotone"
            dataKey="rate"
            stroke="var(--primary)"
            strokeWidth={2.5}
            dot={{ r: 3.5, fill: "var(--card)", stroke: "var(--primary)", strokeWidth: 2 }}
            activeDot={{ r: 5, fill: "var(--primary)", stroke: "var(--card)", strokeWidth: 2 }}
            connectNulls
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
      <figcaption className={styles.chartCaption}>
        <span className={styles.legendLine} aria-hidden="true" />
        Frequência da semana
        <span className={styles.legendDash} aria-hidden="true" />
        Atenção abaixo de 75%
      </figcaption>
    </figure>
  );
}
