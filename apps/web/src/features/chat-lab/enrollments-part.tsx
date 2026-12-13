"use client";

import type { ChatUIMessage } from "@lazuli/api";
import { Alert, AlertContent, AlertDescription, AlertTitle } from "@lazuli/ui/components/alert";
import { Badge } from "@lazuli/ui/components/badge";
import { EmptyState } from "@lazuli/ui/components/empty-state";
import { InlineSkeleton } from "@lazuli/ui/components/inline-skeleton";
import {
  Table,
  TableBody,
  TableContainer,
  TableHeader,
  TableRow,
} from "@lazuli/ui/components/table";
import { TableCell, TableHead } from "@lazuli/ui/components/table-cells";
import type { ReactElement } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { monthLabel, TOOLTIP_STYLE } from "~/features/finance-analytics/chart-shared";
import { formatDateOnlyBR } from "~/lib/format";
import { drawIn, useDrawOnce } from "~/lib/use-draw-once";

import { labCopy } from "./copy";

type EnrollmentsPart = Extract<ChatUIMessage["parts"][number], { type: "tool-enrollmentsByMonth" }>;
type Enrollments = Extract<EnrollmentsPart, { state: "output-available" }>["output"];

const BAR_RADIUS = 3;
const CHART_HEIGHT = 220;
const YEAR_DIGITS = 2;
const YEAR_START = 2;

/** `2026-07` → `jul/26`, so a period that crosses a year stays unambiguous. */
function monthTick(month: string): string {
  return `${monthLabel(month)}/${month.slice(YEAR_START, YEAR_START + YEAR_DIGITS)}`;
}

/** Renders the enrollments tool part in each of its states: loading, error, empty and chart. */
/** `live` draws the chart in once, for a result that arrived while its answer streamed. */
export function EnrollmentsToolPart({
  part,
  live = false,
}: {
  part: EnrollmentsPart;
  live?: boolean;
}): ReactElement | null {
  if (part.state === "input-streaming" || part.state === "input-available")
    return (
      <p className="flex items-center gap-2 text-caption text-muted-foreground" role="status">
        <InlineSkeleton className="w-10" shape="block" />
        {labCopy.toolLoading}
      </p>
    );
  if (part.state === "output-error")
    return (
      <Alert variant="destructive">
        <AlertContent>
          <AlertTitle>{labCopy.toolErrorTitle}</AlertTitle>
          <AlertDescription>{part.errorText}</AlertDescription>
        </AlertContent>
      </Alert>
    );
  if (part.state !== "output-available") return null;
  if (part.output.months.length === 0)
    return <EmptyState description={labCopy.toolEmptyDescription} title={labCopy.toolEmptyTitle} />;
  return <EnrollmentsResult live={live} result={part.output} />;
}

function EnrollmentsResult({ result, live }: { result: Enrollments; live: boolean }): ReactElement {
  const animate = useDrawOnce(live);
  return (
    <section className="grid min-w-0 gap-3 rounded-xl border border-border bg-card p-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-control font-semibold text-heading">{labCopy.chartTitle}</h3>
        <Badge variant="warning">{labCopy.fictitious}</Badge>
        <p className="ml-auto text-caption text-muted-foreground">
          {labCopy.total}: <span className="font-semibold text-foreground">{result.total}</span>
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
            allowDecimals={false}
            axisLine={false}
            fontSize={12}
            stroke="var(--muted-foreground)"
            tickLine={false}
            width={32}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            cursor={{ fill: "var(--muted)", fillOpacity: 0.5 }}
            labelFormatter={(value) => (typeof value === "string" ? monthTick(value) : "")}
          />
          <Bar
            dataKey="enrollments"
            fill="var(--chart-1)"
            {...drawIn(animate)}
            maxBarSize={36}
            name={labCopy.series}
            radius={[BAR_RADIUS, BAR_RADIUS, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
      <details>
        <summary className="cursor-pointer text-caption text-muted-foreground">
          {labCopy.rowsSummary} ({result.rows.length})
        </summary>
        <TableContainer className="mt-2 max-h-64 overflow-y-auto">
          <Table density="dense">
            <TableHeader>
              <TableRow>
                <TableHead>{labCopy.student}</TableHead>
                <TableHead>{labCopy.className}</TableHead>
                <TableHead>{labCopy.enrolledOn}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.studentName}</TableCell>
                  <TableCell>{row.className}</TableCell>
                  <TableCell>{formatDateOnlyBR(row.enrolledOn)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </details>
    </section>
  );
}
