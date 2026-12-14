import { categoryLabel } from "../catalog-blocks/chart-rows";
import { useRef, type ReactElement } from "react";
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

function useScatterPoints(result: Result): {
  points: { horizontal: number; vertical: number; label: string }[];
  extremes: Set<string>;
  label: React.RefObject<HTMLParagraphElement | null>;
  symbol: (props: {
    cx?: number | undefined;
    cy?: number | undefined;
    index: number;
  }) => ReactElement;
} {
  const label = useRef<HTMLParagraphElement>(null);
  function setFocused(text: string): void {
    if (label.current) label.current.textContent = text;
  }
  const horizontal = result.measures[0]!;
  const vertical = result.measures[1]!;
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
  const extremes = new Set<string>();
  for (const key of ["horizontal", "vertical"] as const) {
    const ordered = points.toSorted((left, right) => left[key] - right[key]);
    if (ordered.length > 0 && ordered[0]![key] !== ordered.at(-1)![key]) {
      extremes.add(ordered[0]!.label);
      extremes.add(ordered.at(-1)!.label);
    }
  }
  function symbol({
    cx,
    cy,
    index,
  }: {
    cx?: number | undefined;
    cy?: number | undefined;
    index: number;
  }): ReactElement {
    const point = points[index]!;
    const description = [
      point.label,
      formatMeasure(point.horizontal, horizontal.unit),
      formatMeasure(point.vertical, vertical.unit),
    ].join(" · ");
    return (
      <circle
        cx={cx}
        cy={cy}
        r={5}
        fill="var(--chart-1)"
        stroke={extremes.has(point.label) ? "var(--foreground)" : "none"}
        role="img"
        tabIndex={0}
        aria-label={description}
        onFocus={() => setFocused(description)}
        onBlur={() => setFocused("")}
      >
        <title>{description}</title>
      </circle>
    );
  }
  return { points, extremes, label, symbol };
}
export function ScatterPlot({ result }: { result: Result }): ReactElement {
  const { points, extremes, label, symbol } = useScatterPoints(result);
  const horizontal = result.measures[0]!;
  const vertical = result.measures[1]!;
  const animate = useChartMotion();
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
          <Scatter shape={symbol} data={points} fill="var(--chart-1)" {...drawIn(animate)} />
        </ScatterChart>
      </ResponsiveContainer>
      <figcaption className="text-caption text-muted-foreground">
        Horizontal · {horizontal.label} / Vertical · {vertical.label}
        <p ref={label} />
        <p>{extremes.size > 0 && "Extremos destacados · " + [...extremes].join(", ")}</p>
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
