import type {
  DrawnChart,
  DrawnLayer,
  DrawnPanel,
  DrawnSeries,
  Point,
} from "../../../../../packages/api/scripts/lapis-criativo/layers-drawn";
import { colorsFor } from "../assistant/chart-style";
import { formatAmount } from "../assistant/columns";
import { formatValue, tick } from "../catalog-blocks/format";
import type { CellValue } from "../catalog-blocks/spec";
import { axisDomain, type Domain } from "../inicio/answer/chart-rules";

/* Lays a checked chart out for recharts: one row for each place, one column for each layer. */

export type Slot = number | [number, number] | null;
export type LayerRow = { place: string | number } & Record<string, Slot | string>;
type Kind = DrawnPanel["kind"];

const QUIET = "var(--muted-foreground)";
const POINTS_PER_INDEX = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export const isSeries = (layer: DrawnLayer): layer is DrawnSeries => "stack" in layer;
/** The column that holds only the way to the month under way and out of it. */
export const openColumnOf = (index: number): string => `open${String(index)}`;
export const columnOf = (index: number): string => `layer${String(index)}`;

export function valueText(value: number | null, kind: Kind): string {
  if (value === null) return "—";
  if (kind === "index" || kind === "points") return POINTS_PER_INDEX.format(value);
  const type = kind === "money" || kind === "percent" ? kind : "number";
  return formatAmount({ value, type });
}
export function axisType(kind: Kind): "money" | "percent" | "number" {
  return kind === "money" || kind === "percent" ? kind : "number";
}

/** A place on the axis: `dez/26` on the ticks, `dezembro de 2026` where there is room. */
export function placeText(value: CellValue, long = false): string {
  return long ? formatValue({ value, type: "date" }) : tick(value);
}

/** A band is context and stays grey; the series take the palette in order, the first one in blue. */
export function layerColors(layers: readonly DrawnLayer[]): string[] {
  const own = layers.filter((layer) => isSeries(layer));
  const colors = colorsFor(own.map(({ name }) => name));
  return layers.map((layer) => (isSeries(layer) ? colors[own.indexOf(layer)] : undefined) ?? QUIET);
}

function slotOf(layer: DrawnLayer, place: string | number): Slot {
  if (isSeries(layer)) return layer.points.find(({ x }) => x === place)?.y ?? null;
  if (layer.mark !== "band") return null;
  const point = layer.points.find(({ x }) => x === place);
  return point && point.low !== null && point.high !== null ? [point.low, point.high] : null;
}
/** The place still under way for a layer; another period under it is already over. */
export function openPlace({ places }: DrawnChart, layer: DrawnSeries): string | number | undefined {
  return layer.shifted ? undefined : places.find(({ partial }) => partial)?.key;
}
function alignedRows(chart: DrawnChart, { layers }: DrawnPanel): LayerRow[] {
  const { places } = chart;
  return places.map(({ key, label }, at) => {
    const row: LayerRow = { place: key, label };
    for (const [index, layer] of layers.entries()) {
      const value = slotOf(layer, key);
      const open = isSeries(layer) && layer.mark === "line" ? openPlace(chart, layer) : undefined;
      const beside = [places[at - 1], places[at], places[at + 1]].some(
        (place) => place?.key === open,
      );
      row[columnOf(index)] = key === open ? null : value;
      if (open !== undefined) row[openColumnOf(index)] = beside ? value : null;
    }
    return row;
  });
}
/** On a numeric x two marks may share a place, so each one has a row of its own. */
function scatteredRows({ layers }: DrawnPanel): LayerRow[] {
  return layers
    .flatMap((layer, index) =>
      isSeries(layer)
        ? layer.points.map(({ x, y }): LayerRow => ({ place: x, [columnOf(index)]: y }))
        : [],
    )
    .toSorted((left, right) => Number(left.place) - Number(right.place));
}
export function rowsOf(chart: DrawnChart, panel: DrawnPanel): LayerRow[] {
  return chart.axis === "number" ? scatteredRows(panel) : alignedRows(chart, panel);
}

/** Every height the panel has to hold: piles as their sum, levels and bands as they are. */
function heights({ layers }: DrawnPanel): number[] {
  const piles = new Map<string | number, number>();
  const found: number[] = [];
  for (const layer of layers) {
    if ("value" in layer) found.push(layer.value);
    else if (!isSeries(layer))
      found.push(...layer.points.flatMap(({ low, high }) => [low ?? high ?? 0, high ?? low ?? 0]));
    else
      for (const { x, y } of layer.points) {
        if (y === null) continue;
        if (layer.stack) piles.set(x, (piles.get(x) ?? 0) + y);
        else found.push(y);
      }
  }
  return [...found, ...piles.values()];
}
const BASE = 100;
const INDEX_STEPS = [5, 10, 20, 25, 50, 100, 200, 500];
const INDEX_LINES = 5;
/** Steps counted from the base, so that 100 is always one of the lines. */
function indexDomain(values: readonly number[]): Domain {
  const low = Math.min(BASE, ...values);
  const high = Math.max(BASE, ...values);
  const step = INDEX_STEPS.find((one) => (high - low) / one <= INDEX_LINES - 1) ?? BASE * BASE;
  const min = BASE - Math.ceil((BASE - low) / step) * step;
  const max = BASE + Math.ceil((high - BASE) / step) * step;
  return { min, max: max > min ? max : min + step, labelBars: false };
}
export function indexTicks({ min, max }: Domain): number[] {
  const step = INDEX_STEPS.find((one) => (max - min) / one <= INDEX_LINES) ?? BASE * BASE;
  const below = Math.ceil((BASE - min) / step) * step;
  const ticks: number[] = [];
  for (let tick = BASE - below; tick <= max; tick += step) if (tick >= min) ticks.push(tick);
  return ticks;
}
export function domainOf(panel: DrawnPanel): Domain {
  if (panel.kind === "index") return indexDomain(heights(panel));
  const bars = panel.layers.some(
    (layer) => isSeries(layer) && (layer.mark === "bar" || layer.stack),
  );
  return axisDomain(heights(panel), { bars, type: axisType(panel.kind) });
}

export function pointAt(layer: DrawnSeries, place: string | number): Point | undefined {
  return layer.points.find(({ x }) => x === place);
}

const ABSENT = {
  unrecorded: "sem registro",
  unread: "fora do período consultado",
  blank: "sem valor",
} as const;
export type Reading = { label: string; value: string; color?: string };

function nameAt({ name }: DrawnLayer, from: string | undefined): string {
  return from ? `${name} (${placeText(from)})` : name;
}
function readingAt(
  layer: DrawnLayer,
  { place, kind, color }: { place: string | number; kind: Kind; color: string },
): Reading[] {
  if ("value" in layer) return [];
  if (!isSeries(layer)) {
    const point = layer.points.find(({ x }) => x === place);
    if (!point) return [];
    const value = `${valueText(point.low, kind)} a ${valueText(point.high, kind)}`;
    return [{ label: nameAt(layer, point.from), value, color }];
  }
  // Points on a numeric x may share their place; each one is named.
  return layer.points
    .filter(({ x }) => x === place)
    .map(({ y, from, absent, label }) => ({
      label: label ?? nameAt(layer, from),
      value: absent ? ABSENT[absent] : valueText(y, kind),
      color,
    }));
}
/** What the note says about a place: every layer, with the month it is really from. */
export function readingsAt(panel: DrawnPanel, place: string | number): Reading[] {
  const colors = layerColors(panel.layers);
  return panel.layers.flatMap((layer, index) =>
    readingAt(layer, { place, kind: panel.kind, color: colors[index] ?? QUIET }),
  );
}

const LIST = new Intl.ListFormat("pt-BR");
const FEW = 3;
function listed(places: readonly string[]): string {
  const named = places.slice(0, FEW).map((place) => placeText(place));
  const rest = places.length - named.length;
  return LIST.format(rest > 0 ? [...named, `mais ${String(rest)}`] : named);
}
/** What the drawing cannot say by itself: what is missing, what is partial, what was left out. */
export function notesOf({
  panels,
  places,
  axis,
  dropped,
  leftOut,
  meanWithout,
}: DrawnChart): string[] {
  const series = panels.flatMap(({ layers }) => layers.filter((layer) => isSeries(layer)));
  const notes = series.flatMap(({ name, points }) =>
    (["unrecorded", "unread"] as const).flatMap((absent) => {
      const missing = points.filter((point) => point.absent === absent);
      if (missing.length === 0) return [];
      return [
        `${name}: ${ABSENT[absent]} em ${listed(missing.map(({ x, from }) => from ?? String(x)))}.`,
      ];
    }),
  );
  const partial = places.find((place) => place.partial);
  if (partial && axis === "month")
    notes.push(`O mês de ${placeText(partial.key)} ainda está em curso.`);
  if (leftOut) notes.push(`${placeText(leftOut)} ficou de fora: o mês ainda está em curso.`);
  if (meanWithout)
    notes.push(`A média não conta ${placeText(meanWithout)}, que ainda está em curso.`);
  if (dropped > 0)
    notes.push(
      dropped === 1
        ? "Uma parte deste gráfico não pôde ser desenhada."
        : `${String(dropped)} partes deste gráfico não puderam ser desenhadas.`,
    );
  return notes;
}
