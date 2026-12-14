"use client";

import type { ChatUIMessage } from "@lazuli/api";
import { Badge } from "@lazuli/ui/components/badge";
import { EmptyState } from "@lazuli/ui/components/empty-state";
import type { ReactElement } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { labCopy } from "~/features/chat-lab/copy";
import {
  CHART_COLORS,
  ChartLegend,
  compactMoney,
  monthLabel,
  TOOLTIP_STYLE,
} from "~/features/finance-analytics/chart-shared";
import { formatBRLFromCents } from "~/lib/format";
import { drawIn, useDrawOnce } from "~/lib/use-draw-once";

import { elementsCopy } from "./copy";

type RevenueOutput = Extract<
  Extract<ChatUIMessage["parts"][number], { type: "tool-revenueByMonth" }>,
  { state: "output-available" }
>["output"];
type Revenue = Extract<RevenueOutput, { status: "ok" }>;

const BAR_RADIUS = 3;
const CHART_HEIGHT = 220;
const YEAR_START = 2;
const YEAR_END = 4;
const [RECEIVED_COLOR = "var(--chart-1)", EXPECTED_COLOR = "var(--muted-foreground)"] = [
  CHART_COLORS[0],
  CHART_COLORS[3],
];

function monthTick(month: string): string {
  return `${monthLabel(month)}/${month.slice(YEAR_START, YEAR_END)}`;
}

/** Expected and received revenue per month, from an allowed call to the fictitious revenue tool. */
/** `live` draws the bars in once, for a result that arrived while its answer streamed. */
export function RevenueChart({ result, live }: { result: Revenue; live: boolean }): ReactElement {
  const animate = useDrawOnce(live);
  if (result.months.length === 0)
    return (
      <EmptyState
        description={labCopy.toolEmptyDescription}
        title={elementsCopy.revenueEmptyTitle}
      />
    );
  return (
    <section className="grid min-w-0 gap-3 rounded-xl border border-border bg-card p-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-control font-semibold text-heading">{elementsCopy.revenueTitle}</h3>
        <Badge variant="warning">{labCopy.fictitious}</Badge>
        <p className="ml-auto text-caption text-muted-foreground">
          {elementsCopy.revenueReceived}:{" "}
          <span className="font-semibold text-foreground">
            {formatBRLFromCents(result.receivedCents)}
          </span>{" "}
          {elementsCopy.revenueOf} {formatBRLFromCents(result.expectedCents)}
        </p>
      </header>
      <ResponsiveContainer height={CHART_HEIGHT} minWidth={0} width="100%">
        <BarChart accessibilityLayer data={result.months}>
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <XAxis
            axisLine={false}
            dataKey="month"
            fontSize={12}
            stroke="var(--muted-foreground)"
            tickFormatter={monthTick}
            tickLine={false}
          />
          <YAxis
            axisLine={false}
            fontSize={12}
            stroke="var(--muted-foreground)"
            tickFormatter={compactMoney}
            tickLine={false}
            width={44}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            cursor={{ fill: "var(--muted)", fillOpacity: 0.5 }}
            formatter={(value) => (typeof value === "number" ? formatBRLFromCents(value) : "")}
            labelFormatter={(value) => (typeof value === "string" ? monthTick(value) : "")}
          />
          <Bar
            dataKey="expectedCents"
            fill={EXPECTED_COLOR}
            {...drawIn(animate)}
            maxBarSize={28}
            name={elementsCopy.revenueExpected}
            radius={[BAR_RADIUS, BAR_RADIUS, 0, 0]}
          />
          <Bar
            dataKey="receivedCents"
            fill={RECEIVED_COLOR}
            {...drawIn(animate)}
            maxBarSize={28}
            name={elementsCopy.revenueReceived}
            radius={[BAR_RADIUS, BAR_RADIUS, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
      <footer className="flex flex-wrap gap-4">
        <ChartLegend color={EXPECTED_COLOR} label={elementsCopy.revenueExpected} />
        <ChartLegend color={RECEIVED_COLOR} label={elementsCopy.revenueReceived} />
      </footer>
    </section>
  );
}
