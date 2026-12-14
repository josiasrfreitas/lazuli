import { categoryLabel } from "../catalog-blocks/chart-rows";
import type { ReactElement } from "react";
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Table,
  TableBody,
  TableContainer,
  TableHeader,
  TableRow,
} from "@lazuli/ui/components/table";
import { TableCell, TableHead } from "@lazuli/ui/components/table-cells";
import { drawIn, useChartMotion } from "../catalog-blocks/use-motion";
import { TOOLTIP_STYLE } from "../finance-analytics/chart-shared";
import { formatMeasure, type Result } from "./contract";
import { amount, matrix } from "./matrix";

export function ScatterPlot({ result }: { result: Result }): ReactElement {
  const horizontal = result.measures[0]!;
  const vertical = result.measures[1]!;
  const animate = useChartMotion();
  const points = result.rows.flatMap((row) => {
    const first = amount(row, horizontal);
    const second = amount(row, vertical);
    return first === null || second === null
      ? []
      : [
          {
            horizontal: first,
            vertical: second,
            label: categoryLabel(row[result.dimensions[0]!.name]),
          },
        ];
  });
  return (
    <figure>
      <ResponsiveContainer width="100%" height={240}>
        <ScatterChart accessibilityLayer>
          <CartesianGrid stroke="var(--chart-grid)" />
          <XAxis
            type="number"
            dataKey="horizontal"
            name={horizontal.label}
            tickFormatter={(value: number) => formatMeasure(value, horizontal.unit)}
            fontSize={11}
            stroke="var(--muted-foreground)"
            padding={{ right: 30 }}
          />
          <YAxis
            type="number"
            dataKey="vertical"
            name={vertical.label}
            tickFormatter={(value: number) => formatMeasure(value, vertical.unit)}
            width={88}
            fontSize={11}
            stroke="var(--muted-foreground)"
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(...[value, name, entry]) => [
              formatMeasure(
                Number(value),
                name === horizontal.label ? horizontal.unit : vertical.unit,
              ),
              String((entry.payload as { label: string }).label) + " · " + String(name),
            ]}
          />
          <Scatter data={points} fill="var(--chart-1)" {...drawIn(animate)} />
        </ScatterChart>
      </ResponsiveContainer>
      <figcaption className="text-caption text-muted-foreground">
        Horizontal · {horizontal.label} / Vertical · {vertical.label}
      </figcaption>
    </figure>
  );
}

const PERCENT = 100;
const INTENSITY = 0.4;
export function Funnel({ result }: { result: Result }): ReactElement {
  const measure = result.measures[0]!;
  let maximum = 0;
  for (const row of result.rows) maximum = Math.max(maximum, amount(row, measure) ?? 0);
  return (
    <ol className="grid gap-3">
      {result.rows.map((row) => {
        const stage = categoryLabel(row[result.dimensions[0]!.name]);
        const value = amount(row, measure);
        const width = maximum ? Math.max(0, value ?? 0) / maximum : 0;
        return (
          <li key={stage} className="grid gap-1">
            <div className="flex justify-between text-caption">
              <span>{stage}</span>
              <strong>{formatMeasure(value, measure.unit)}</strong>
            </div>
            <svg width="100%" height="24" aria-hidden="true">
              <rect
                x={((1 - width) / 2) * PERCENT + "%"}
                width={width * PERCENT + "%"}
                height="24"
                rx="4"
                fill="var(--chart-1)"
              />
            </svg>
          </li>
        );
      })}
    </ol>
  );
}

export function Cohort({ result }: { result: Result }): ReactElement {
  const grid = matrix(result);
  return (
    <TableContainer>
      <Table density="compact" className="min-w-0" aria-label={result.measures[0]!.label}>
        <TableHeader>
          <TableRow>
            <TableHead>{grid.dimensions[0]!.label}</TableHead>
            {grid.measures.map((measure) => (
              <TableHead key={measure.name}>{measure.label}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {grid.rows.map((row) => (
            <TableRow key={String(row.category)}>
              <TableCell>{row.category}</TableCell>
              {grid.measures.map((measure) => {
                const value = amount(row, measure);
                return (
                  <TableCell key={measure.name}>
                    <span className="relative block px-2 py-1 text-center tabular-nums">
                      <svg className="absolute inset-0 size-full" aria-hidden="true">
                        <rect
                          width="100%"
                          height="100%"
                          rx="5"
                          fill="var(--chart-1)"
                          opacity={Math.min(1, Math.max(0, value ?? 0)) * INTENSITY}
                        />
                      </svg>
                      <span className="relative">{formatMeasure(value, "ratio")}</span>
                    </span>
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
