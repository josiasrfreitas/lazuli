import { scatterPoints } from "./presentation";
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

const LABEL_DISTANCE = 14;
const LABEL_BASELINE = 4;
type Offset = { dx: number; dy: number };
function extremeMarkers(points: ReturnType<typeof scatterPoints>): {
  extremes: string[][];
  numbers: (number | undefined)[];
  offsets: Offset[];
} {
  const extremes: string[][] = [];
  const offsets: Offset[] = [];
  const markers = new Map<string, number>();
  const bounds = (axis: "horizontal" | "vertical"): number[] => {
    const coordinates = points.map((point) => point[axis]);
    const min = Math.min(...coordinates);
    const max = Math.max(...coordinates);
    return min === max ? [] : [min, max];
  };
  const horizontal = bounds("horizontal");
  const vertical = bounds("vertical");
  const numbers = points.map((point) => {
    if (!horizontal.includes(point.horizontal) && !vertical.includes(point.vertical)) return;
    const key = JSON.stringify([point.horizontal, point.vertical]);
    const existing = markers.get(key);
    if (existing) {
      extremes[existing - 1]!.push(point.label);
      return existing;
    }
    // Place each label beyond the boundary where no other dot can cover it.
    offsets.push(
      horizontal.includes(point.horizontal)
        ? {
            dx: point.horizontal === horizontal[0] ? -LABEL_DISTANCE : LABEL_DISTANCE,
            dy: LABEL_BASELINE,
          }
        : {
            dx: 0,
            dy:
              LABEL_BASELINE + (point.vertical === vertical[0] ? LABEL_DISTANCE : -LABEL_DISTANCE),
          },
    );
    const number = extremes.push([point.label]);
    markers.set(key, number);
    return number;
  });
  return { extremes, numbers, offsets };
}
function useScatterPoints(result: Result): {
  points: { horizontal: number; vertical: number; label: string }[];
  extremes: string[][];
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
  const points = scatterPoints(result);
  const { extremes, numbers, offsets } = extremeMarkers(points);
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
    const marker = numbers[index];
    return (
      <g>
        <circle
          cx={cx}
          cy={cy}
          r={5}
          fill="var(--chart-1)"
          stroke={marker ? "var(--foreground)" : "none"}
          role="img"
          tabIndex={0}
          aria-label={description}
          onFocus={() => setFocused(description)}
          onBlur={() => setFocused("")}
        >
          <title>{description}</title>
        </circle>
        {marker && numbers.indexOf(marker) === index && (
          <text
            x={cx}
            y={cy}
            {...offsets[marker - 1]}
            textAnchor="middle"
            fontSize={11}
            fill="var(--foreground)"
            stroke="var(--background)"
            strokeWidth={3}
            paintOrder="stroke"
            pointerEvents="none"
            aria-hidden="true"
          >
            {marker}
          </text>
        )}
      </g>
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
            padding={{ left: 22, right: 30 }}
          />
          <YAxis
            padding={{ bottom: 22, top: 22 }}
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
        {extremes.length > 0 && (
          <>
            Mínimos e máximos por eixo
            <ul>
              {extremes.map((names, index) => (
                <li key={JSON.stringify(names)}>
                  {index + 1} · {names.join(", ")}
                </li>
              ))}
            </ul>
          </>
        )}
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
