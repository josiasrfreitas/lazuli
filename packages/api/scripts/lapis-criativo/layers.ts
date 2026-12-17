import { PartError, requirePart } from "../../src/assistant/visuals.js";
import {
  axisKeys,
  MAX_KEYS,
  monthsBetween,
  shiftMonth,
  wasRead,
  type Axis,
  type Key,
} from "./layers-axis.js";
import {
  draftsOf,
  oneLine,
  type Adjusted,
  type Context,
  type Draft,
  type Setting,
} from "./layers-draft.js";
import type {
  DrawnBand,
  DrawnChart,
  DrawnLayer,
  DrawnPanel,
  DrawnSeries,
  Point,
} from "./layers-drawn.js";
import type { LayeredChart } from "./layers-schema.js";
import { whollyRead } from "./layers-zero.js";

/*
 * Checks a chart of layers against its results and gives the screen what to draw. A layer that
 * fails leaves alone, with the reason; the ones that stay are drawn and the chart says one is out.
 */

/** `adjusted` holds the means taken again without the month under way. */
export type Resolved = { chart: DrawnChart | null; problems: string[]; adjusted: Adjusted[] };
export type { Adjusted } from "./layers-draft.js";
type Panel = { title: string | null; drafts: Draft[] };

const maxPanels = 3;
const maxLayers = 5;
const monthWidth = 7;

const isSeries = (layer: DrawnLayer): layer is DrawnSeries => "stack" in layer;
const hasPoints = (layer: DrawnLayer): layer is DrawnSeries | DrawnBand => "points" in layer;

/** The day or month still under way, whose value is not whole yet. */
function underWay(axis: Axis, today: string): string | null {
  if (axis === "month") return today.slice(0, monthWidth);
  return axis === "day" ? today : null;
}

function stand(
  points: readonly Point[],
  { focus, goal, current }: { focus: string; goal: number | null; current: string | null },
): void {
  const filled = points.filter(({ y }) => y !== null);
  // Half a month is not the worst month.
  const whole = filled.filter(({ x, from }) => (from ?? x) !== current);
  const values = (list: readonly Point[]): number[] => list.map(({ y }) => y ?? 0);
  const chosen: Record<string, () => readonly Point[]> = {
    "@max": () => filled.filter(({ y }) => y === Math.max(...values(filled))),
    "@min": () => whole.filter(({ y }) => y === Math.min(...values(whole))),
    "@last": () => filled.slice(-1),
    "@goal": () => filled.filter(({ y }) => goal !== null && (y ?? 0) >= goal),
  };
  for (const point of chosen[focus]?.() ?? []) point.strong = true;
}
function emphasize(drafts: readonly Draft[], current: string | null): void {
  const goal = drafts.flatMap(({ layer }) => (layer.mark === "goal" ? [layer.value] : []))[0];
  for (const { layer, focus } of drafts)
    if (isSeries(layer) && focus) stand(layer.points, { focus, goal: goal ?? null, current });
}

async function settle(
  { title, layers }: LayeredChart["panels"][number],
  { setting, problems }: { setting: Setting; problems: string[] },
): Promise<Panel | null> {
  const drafts: Draft[] = [];
  for (const [index, layer] of layers.entries()) {
    try {
      requirePart(index < maxLayers, "use até 5 camadas por painel.");
      const found = await draftsOf(layer, setting);
      const unit = drafts.find(({ measure }) => measure)?.measure?.unit;
      requirePart(
        !unit || found.every(({ measure }) => !measure || measure.unit === unit),
        "a unidade difere da do painel. Use outro painel ou índice base 100 (_indice).",
      );
      drafts.push(...found);
    } catch (error) {
      if (!(error instanceof PartError)) throw error;
      problems.push(`${layer.name}: ${error.message}`);
    }
  }
  if (!drafts.some(({ layer }) => isSeries(layer))) return null;
  return { title, drafts };
}

/** An index compares paces, and the pace of half a month is not one. */
function withoutCurrent(drafts: readonly Draft[], current: string): boolean {
  let left = false;
  for (const { layer, measure, places } of drafts) {
    if (measure?.kind !== "index" || !isSeries(layer) || layer.shifted) continue;
    // With nothing else to show, half a month is better than an empty chart.
    if (layer.points.every(({ x }) => x === current)) continue;
    const kept = layer.points.filter(({ x }) => x !== current);
    if (kept.length === layer.points.length) continue;
    layer.points = kept;
    places.delete(current);
    left = true;
  }
  return left;
}

/** A layer with no place in common with any other is compared with nothing. */
function apart(drafts: readonly Draft[]): DrawnLayer | undefined {
  const placed = drafts.filter(({ layer }) => hasPoints(layer));
  return placed.find(({ places }) => {
    const others = placed.filter((other) => other.places !== places);
    return (
      others.length > 0 &&
      !others.some((other) => [...places.keys()].some((x) => other.places.has(x)))
    );
  })?.layer;
}

/** One point for each place, so a hole is a hole and says why, and a counted nothing is a zero. */
function fill(
  { layer, read, counted }: Draft,
  { keys, today }: { keys: readonly Key[]; today: string },
): DrawnLayer {
  if (!isSeries(layer)) return layer;
  const at = new Map(layer.points.map((point) => [point.x, point]));
  const moved = layer.points.find(({ from }) => from);
  const back = moved?.from ? monthsBetween(String(moved.x), moved.from) : 0;
  const points = keys.map((x): Point => {
    const point = at.get(x);
    if (point) return point.y === null ? { ...point, absent: "blank" } : point;
    const from = back === 0 ? String(x) : shiftMonth(String(x), back);
    const [period] = read;
    if (counted && read.length === 1 && period && whollyRead(from, { ...period, today }))
      return { x, ["y"]: 0, ...(back === 0 ? {} : { from }) };
    const absent = wasRead(from, read) ? "unrecorded" : "unread";
    return { x, ["y"]: null, absent, ...(back === 0 ? {} : { from }) };
  });
  return { ...layer, points };
}

function drawPanel({ title, drafts }: Panel, setting: Setting): DrawnPanel {
  const measure = drafts.find((draft) => draft.measure)?.measure;
  const names = drafts.find((draft) => draft.names)?.names;
  return {
    title: title && oneLine(title) ? setting.reveal(title) : null,
    kind: measure?.kind ?? "number",
    unit: measure?.unit ?? "number",
    ...(setting.axis === "number" && names ? { names } : {}),
    layers: drafts.map((draft) => {
      return { ...draft.layer, name: setting.reveal(draft.layer.name) };
    }),
  };
}

function checkFrame({ title, panels }: LayeredChart): void {
  requirePart(oneLine(title), "use um título de uma linha.");
  requirePart(panels.length > 0 && panels.length <= maxPanels, "use de 1 a 3 painéis.");
}

async function assemble(
  chart: LayeredChart,
  { context, problems, adjusted }: { context: Context; problems: string[]; adjusted: Adjusted[] },
): Promise<DrawnChart | null> {
  checkFrame(chart);
  const { axis, title, width } = chart;
  const setting = { ...context, axis, adjusted };
  const panels: Panel[] = [];
  for (const request of chart.panels) {
    const panel = await settle(request, { setting, problems });
    if (panel) panels.push(panel);
  }
  if (panels.length === 0) return null;
  const drafts = panels.flatMap((panel) => panel.drafts);
  const current = underWay(axis, context.today);
  const leftOut = current && withoutCurrent(drafts, current) ? current : null;
  const alone = axis === "number" ? undefined : apart(drafts);
  requirePart(!alone, `${alone?.name ?? ""}: nenhum x em comum com as outras camadas. Use shift.`);
  const keys = axisKeys(
    drafts.flatMap(({ places }) => [...places.keys()]),
    axis,
  );
  requirePart(axis === "number" || keys.length <= MAX_KEYS, "use até 120 pontos no eixo.");
  const words = new Map(drafts.flatMap(({ places }) => [...places]));
  for (const panel of panels) {
    if (axis !== "number")
      for (const draft of panel.drafts) draft.layer = fill(draft, { keys, today: context.today });
    emphasize(panel.drafts, current);
  }
  return {
    title: context.reveal(title),
    width,
    axis,
    dropped: problems.length,
    places: keys.map((key) => ({
      key,
      label: words.get(key) ?? String(key),
      ...(key === current ? { partial: true as const } : {}),
    })),
    ...(leftOut ? { leftOut } : {}),
    ...(adjusted.length > 0 && current ? { meanWithout: current } : {}),
    panels: panels.map((panel) => drawPanel(panel, setting)),
  };
}

export async function resolveLayers(chart: LayeredChart, context: Context): Promise<Resolved> {
  const problems: string[] = [];
  const adjusted: Adjusted[] = [];
  try {
    return {
      chart: await assemble(chart, { context, problems, adjusted }),
      problems,
      adjusted,
    };
  } catch (error) {
    if (!(error instanceof PartError)) throw error;
    return { chart: null, problems: [...problems, error.message], adjusted };
  }
}
