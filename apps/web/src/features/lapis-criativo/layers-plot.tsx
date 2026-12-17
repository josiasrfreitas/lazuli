"use client";

import type { ReactElement } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type {
  DrawnChart,
  DrawnLayer,
  DrawnPanel,
  DrawnSeries,
} from "../../../../../packages/api/scripts/lapis-criativo/layers-drawn";
import { ChartReading } from "../analytics/blocks/charts/chart-reading";
import { behind } from "../assistant/chart-style";
import { formatAxis } from "../catalog-blocks/format";
import { drawIn, useChartMotion } from "../catalog-blocks/use-motion";
import { axisTicks } from "../inicio/answer/chart-rules";
import {
  axisType,
  columnOf,
  domainOf,
  isSeries,
  layerColors,
  placeText,
  pointAt,
  readingsAt,
  rowsOf,
  valueText,
} from "./layers-model";

/* One panel. Bands lie at the back, then bars, then lines and points, and levels cross them all. */

const FONT_SIZE = 12;
const AXIS_WIDTH = 52;
const MAX_BAR = 44;
const BAR_RADIUS = 3;
const LINE_WIDTH = 2;
const DOT = 2.5;
const SCATTERED_DOT = 4.5;
const STRONG_DOT = 5;
const DENSE = 16;
const BAND_OPACITY = 0.18;
const AREA_OPACITY = 0.16;
const PARTIAL_OPACITY = 0.55;
const SCATTERED_OPACITY = 0.75;
const PANEL_HEIGHT = 232;
const SHARED_HEIGHT = 168;
const MARGIN = { top: 20, right: 8, bottom: 0, left: 0 };
const DASHES = "5 4";
const ROOM = 24;
const DEPTH: Record<DrawnLayer["mark"], number> = {
  band: 0,
  area: 1,
  bar: 2,
  line: 3,
  point: 4,
  rule: 5,
  goal: 5,
};

type Seat = {
  index: number;
  color: string;
  chart: DrawnChart;
  panel: DrawnPanel;
  animate: boolean;
};

/** The figure of what stands out, and the words a layer asked for. */
function writtenAt(
  layer: DrawnSeries,
  { place, seat }: { place: string | number; seat: Seat },
): string {
  const point = pointAt(layer, place);
  if (!point || point.y === null) return "";
  if (point.label) return point.label;
  const told = point.strong && layer.points.some(({ strong }) => !strong);
  return told ? valueText(point.y, seat.panel.kind) : "";
}
function Written({ layer, seat }: { layer: DrawnSeries; seat: Seat }): ReactElement {
  return (
    <LabelList
      dataKey={(row: { place: string | number }) => writtenAt(layer, { place: row.place, seat })}
      fill="var(--foreground)"
      fontSize={FONT_SIZE}
      position="top"
    />
  );
}

function bars(layer: DrawnSeries, seat: Seat): ReactElement {
  const { index, color, chart, animate } = seat;
  const chosen = layer.points.some(({ strong }) => strong);
  return (
    <Bar
      dataKey={columnOf(index)}
      fill={color}
      key={columnOf(index)}
      maxBarSize={MAX_BAR}
      name={layer.name}
      radius={layer.stack ? 0 : [BAR_RADIUS, BAR_RADIUS, 0, 0]}
      {...(layer.stack ? { stackId: "pile", stroke: "var(--card)", strokeWidth: 1.5 } : {})}
      {...drawIn(animate)}
    >
      {chart.places.map(({ key, partial }) => (
        <Cell
          fill={chosen && !pointAt(layer, key)?.strong ? behind(color) : color}
          fillOpacity={partial ? PARTIAL_OPACITY : 1}
          key={String(key)}
        />
      ))}
      <Written layer={layer} seat={seat} />
    </Bar>
  );
}

type DotProps = { cx?: number; cy?: number; payload?: { place?: string | number }; index?: number };
function dots(layer: DrawnSeries, color: string): (props: DotProps) => ReactElement {
  const dense = layer.points.length > DENSE;
  const size = (place: string | number): number => {
    if (pointAt(layer, place)?.strong) return STRONG_DOT;
    if (layer.mark === "point") return SCATTERED_DOT;
    return dense ? 0 : DOT;
  };
  return function Dot({ cx, cy, payload, index }) {
    const at = payload?.place;
    if (cx === undefined || cy === undefined || cy === null || at === undefined)
      return <g key={index} />;
    const opacity = layer.mark === "point" ? SCATTERED_OPACITY : 1;
    return <circle cx={cx} cy={cy} fill={color} fillOpacity={opacity} key={index} r={size(at)} />;
  };
}

function strokes(layer: DrawnSeries, seat: Seat): ReactElement {
  const { index, color, chart, animate } = seat;
  const common = {
    dataKey: columnOf(index),
    name: layer.name,
    stroke: layer.mark === "point" ? "none" : color,
    strokeWidth: LINE_WIDTH,
    // A numeric x gives each mark a row of its own, so every other row is a hole to cross.
    connectNulls: chart.axis === "number",
    dot: dots(layer, color),
    type: "linear" as const,
    ...(layer.shifted ? { strokeDasharray: DASHES } : {}),
    ...drawIn(animate && !layer.shifted),
  };
  if (layer.mark === "area")
    return (
      <Area
        {...common}
        fill={color}
        fillOpacity={AREA_OPACITY}
        key={columnOf(index)}
        {...(layer.stack ? { stackId: "pile" } : {})}
      >
        <Written layer={layer} seat={seat} />
      </Area>
    );
  return (
    <Line {...common} key={columnOf(index)}>
      {chart.axis === "number" ? null : <Written layer={layer} seat={seat} />}
    </Line>
  );
}

function markOf(layer: DrawnLayer, seat: Seat): ReactElement {
  const key = columnOf(seat.index);
  if ("value" in layer)
    return (
      <ReferenceLine
        key={key}
        stroke="var(--foreground)"
        strokeOpacity={0.75}
        strokeWidth={layer.mark === "goal" ? 1.5 : 1}
        y={layer.value}
        {...(layer.mark === "goal" ? {} : { strokeDasharray: DASHES })}
      />
    );
  if (!isSeries(layer))
    return (
      <Area
        activeDot={false}
        dataKey={key}
        fill={seat.color}
        fillOpacity={BAND_OPACITY}
        key={key}
        name={layer.name}
        stroke="none"
        type="linear"
        {...drawIn(seat.animate)}
      />
    );
  return layer.mark === "bar" ? bars(layer, seat) : strokes(layer, seat);
}

function Note({
  panel,
  place,
  axis,
}: {
  panel: DrawnPanel;
  place: string | number;
  axis: DrawnChart["axis"];
}): ReactElement {
  const named = axis === "number" ? undefined : placeText(place, axis !== "category");
  return <ChartReading rows={readingsAt(panel, place)} title={named} />;
}

/** The x the panels share. Only the last one writes it, and all of them keep the same edges. */
function sharedAxis(
  { axis, panels, places }: DrawnChart,
  { last, bare }: { last: boolean; bare: boolean },
): ReactElement {
  const common = {
    axisLine: false,
    dataKey: "place",
    fontSize: FONT_SIZE,
    hide: !last && panels.length > 1,
    stroke: "var(--muted-foreground)",
    tickLine: false,
  };
  if (axis === "number")
    return (
      <XAxis
        {...common}
        allowDecimals={false}
        domain={["dataMin", "dataMax"]}
        padding={{ left: ROOM, right: ROOM }}
        type="number"
      />
    );
  const words = new Map(places.map(({ key, label }) => [key, label]));
  return (
    <XAxis
      {...common}
      interval="equidistantPreserveStart"
      padding={bare ? { left: ROOM, right: ROOM } : { left: 0, right: 0 }}
      tickFormatter={(value: string) => placeText(words.get(value) ?? value)}
    />
  );
}

export function LayersPlot({
  chart,
  panel,
  last,
  group,
}: {
  chart: DrawnChart;
  panel: DrawnPanel;
  last: boolean;
  /** Panels of one chart are read together: the same month lights up in all of them. */
  group: string;
}): ReactElement {
  const animate = useChartMotion();
  const colors = layerColors(panel.layers);
  const domain = domainOf(panel);
  const ticks = axisTicks(domain);
  const several = chart.panels.length > 1;
  // Bars already stand half a place away from the edges.
  const bare = chart.panels.every(({ layers }) => layers.every(({ mark }) => mark !== "bar"));
  const type = axisType(panel.kind);
  const ordered = panel.layers
    .map((layer, index) => ({ layer, index }))
    .toSorted((left, right) => DEPTH[left.layer.mark] - DEPTH[right.layer.mark]);
  return (
    <figure aria-label={panel.title ?? chart.title} className="m-0 min-w-0">
      <ResponsiveContainer
        height={several ? SHARED_HEIGHT : PANEL_HEIGHT}
        minWidth={0}
        width="100%"
      >
        <ComposedChart
          accessibilityLayer
          data={rowsOf(chart, panel)}
          margin={MARGIN}
          {...(several ? { syncId: group } : {})}
        >
          <CartesianGrid stroke="var(--chart-grid)" vertical={chart.axis === "number"} />
          {sharedAxis(chart, { last, bare })}
          <YAxis
            axisLine={false}
            domain={[domain.min, domain.max]}
            fontSize={FONT_SIZE}
            stroke="var(--muted-foreground)"
            tickFormatter={(value: number) => formatAxis({ value, type })}
            tickLine={false}
            width={AXIS_WIDTH}
            {...(ticks ? { ticks } : {})}
          />
          <Tooltip
            content={({ active, label }) =>
              active && label !== undefined ? (
                <Note axis={chart.axis} panel={panel} place={label} />
              ) : null
            }
            cursor={{ stroke: "var(--border-strong)", fill: "var(--muted)", fillOpacity: 0.5 }}
          />
          {ordered.map(({ layer, index }) =>
            markOf(layer, { index, color: colors[index] ?? "", chart, panel, animate }),
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </figure>
  );
}
