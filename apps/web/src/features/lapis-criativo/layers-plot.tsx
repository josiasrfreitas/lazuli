"use client";

import { Fragment, type ReactElement } from "react";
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
import { columnLabel } from "../assistant/columns";
import { formatAxis } from "../catalog-blocks/format";
import { drawIn, useChartMotion } from "../catalog-blocks/use-motion";
import answer from "../inicio/answer/answer.module.css";
import { axisTicks } from "../inicio/answer/chart-rules";
import styles from "./layers.module.css";
import {
  axisType,
  columnOf,
  domainOf,
  isSeries,
  indexTicks,
  layerColors,
  openColumnOf,
  openPlace,
  placeText,
  pointAt,
  readingsAt,
  rowsOf,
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
/** Room for the lowest figure of the axis where no months are written under it. */
const UNNAMED = { ...MARGIN, bottom: 8 };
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
  /** Draws the dot of this place alone. */
  only?: string | number | undefined;
};

/** The figure of what stands out, and the words a layer asked for. The note has the cents. */
function writtenAt(
  layer: DrawnSeries,
  { place, seat }: { place: string | number; seat: Seat },
): string {
  const point = pointAt(layer, place);
  if (!point || point.y === null) return "";
  if (point.label) return point.label;
  // Without a figure, a counted nothing looks like a month that is missing.
  if (point.y === 0 && layer.mark === "bar" && !layer.stack) return "0";
  const told = point.strong && layer.points.some(({ strong }) => !strong);
  return told ? formatAxis({ value: point.y, type: axisType(seat.panel.kind) }) : "";
}
const CHARACTER = 6.8;
/** How far a figure may reach past its bar before it meets the one beside it. */
const REACH = 1.4;
const GAP = 8;
const HALF = 0.5;

function Written({ layer, seat }: { layer: DrawnSeries; seat: Seat }): ReactElement {
  const several = layer.points.filter(({ strong, label }) => strong ?? label).length > 1;
  const { places } = seat.chart;
  return (
    <LabelList
      content={({ x, y, width, value }) => {
        const place = places[Number(value)]?.key;
        const text = place === undefined ? "" : writtenAt(layer, { place, seat });
        const room = Number(width ?? 0);
        const crowded = several && text.length * CHARACTER > room * REACH;
        if (text === "" || (layer.mark === "bar" && crowded)) return null;
        return (
          <text
            className={answer.figureText}
            data-clear=""
            fill="var(--foreground)"
            fontSize={FONT_SIZE}
            textAnchor="middle"
            x={Number(x ?? 0) + room * HALF}
            y={Number(y ?? 0) - GAP}
          >
            {text}
          </text>
        );
      }}
      // Marks without a height are left out of the list, so a label's own index is not its place's.
      dataKey={(row: { place: string | number }) =>
        places.findIndex(({ key }) => key === row.place)
      }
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
          fillOpacity={partial && !layer.shifted ? PARTIAL_OPACITY : 1}
          key={String(key)}
        />
      ))}
      <Written layer={layer} seat={seat} />
    </Bar>
  );
}

type DotProps = { cx?: number; cy?: number; payload?: { place?: string | number }; index?: number };
function dots(layer: DrawnSeries, { color, chart, only }: Seat): (props: DotProps) => ReactElement {
  const dense = layer.points.length > DENSE;
  const size = (place: string | number): number => {
    if (pointAt(layer, place)?.strong) return STRONG_DOT;
    if (layer.mark === "point") return SCATTERED_DOT;
    // A trend over scattered points has no values of its own to point at.
    return dense || chart.axis === "number" ? 0 : DOT;
  };
  const open = openPlace(chart, layer);
  return function Dot({ cx, cy, payload, index }) {
    const at = payload?.place;
    const hidden = only !== undefined && at !== only;
    if (cx === undefined || cy === undefined || cy === null || at === undefined || hidden)
      return <g key={index} />;
    const opacity = layer.mark === "point" ? SCATTERED_OPACITY : 1;
    // What is still under way is an open dot.
    const ring = at === open ? { fill: "var(--card)", stroke: color, strokeWidth: 1.5 } : {};
    return (
      <circle
        cx={cx}
        cy={cy}
        fill={color}
        fillOpacity={opacity}
        key={index}
        r={size(at) + (at === open ? 1 : 0)}
        {...ring}
      />
    );
  };
}

/** A second drawing of a line: nothing of it answers to the pointer. */
const BARE = { activeDot: false, dot: false, tooltipType: "none" } as const;
/** A line over bars carries a rim of the card, or it is lost where it crosses them. */
const RIM = 5;
function overBars({ layers }: DrawnPanel): boolean {
  return layers.some(({ mark }) => mark === "bar");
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
    dot: dots(layer, seat),
    type: "linear" as const,
    ...drawIn(animate),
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
  const line = (
    <Line {...common} key={columnOf(index)}>
      {chart.axis === "number" ? null : <Written layer={layer} seat={seat} />}
    </Line>
  );
  if (layer.mark === "point") return line;
  const rim = overBars(seat.panel)
    ? { ...common, ...BARE, stroke: "var(--card)", strokeWidth: RIM }
    : null;
  const open = openPlace(chart, layer) === undefined ? null : openColumnOf(index);
  return (
    <Fragment key={columnOf(index)}>
      {rim ? <Line {...rim} /> : null}
      {rim && open ? <Line {...rim} dataKey={open} /> : null}
      {open ? (
        // What is under way is not a fall yet, so the way to it is not drawn as one.
        <Line
          {...common}
          {...BARE}
          dataKey={open}
          dot={dots(layer, { ...seat, only: openPlace(chart, layer) })}
          strokeDasharray={DASHES}
          strokeOpacity={PARTIAL_OPACITY}
        />
      ) : null}
      {line}
    </Fragment>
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
  const ticks = panel.kind === "index" ? indexTicks(domain) : axisTicks(domain);
  const several = chart.panels.length > 1;
  // Bars already stand half a place away from the edges.
  const bare = chart.panels.every(({ layers }) => layers.every(({ mark }) => mark !== "bar"));
  const type = axisType(panel.kind);
  const ordered = panel.layers
    .map((layer, index) => ({ layer, index }))
    .toSorted((left, right) => DEPTH[left.layer.mark] - DEPTH[right.layer.mark]);
  return (
    <figure aria-label={panel.title ?? chart.title} className="m-0 min-w-0">
      {panel.names ? <p className={styles.up}>{columnLabel(panel.names.up)}</p> : null}
      <ResponsiveContainer
        height={several ? SHARED_HEIGHT : PANEL_HEIGHT}
        minWidth={0}
        width="100%"
      >
        <ComposedChart
          accessibilityLayer
          data={rowsOf(chart, panel)}
          margin={last ? MARGIN : UNNAMED}
          {...(several ? { syncId: group } : {})}
        >
          <CartesianGrid stroke="var(--chart-grid)" vertical={chart.axis === "number"} />
          {sharedAxis(chart, { last, bare })}
          <YAxis
            axisLine={false}
            domain={[domain.min, domain.max]}
            fontSize={FONT_SIZE}
            interval={0}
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
      {panel.names ? <p className={styles.across}>{columnLabel(panel.names.across)}</p> : null}
    </figure>
  );
}
