import { additiveColumns } from "../../src/assistant/calculation/units.js";
import { shownColumn, wordFor, type SourceLabels } from "../../src/assistant/presentation.js";
import type { Cell, Result, Row } from "../../src/assistant/result.js";
import { PartError, requirePart } from "../../src/assistant/visuals.js";
import { keyOf, periodsOf, shiftMonth, type Axis, type Bounds, type Key } from "./layers-axis.js";
import type { DrawnLayer, Origin, Point } from "./layers-drawn.js";
import { spokenGoal } from "./layers-goal.js";
import type { Layer } from "./layers-schema.js";
import { flat, meanOfWholeMonths } from "./layers-mean.js";
import { countsEvents, type Proof } from "./layers-zero.js";
import { measureOf, type Measure } from "./layers-units.js";

/* One layer checked against its own result. What the layers owe each other is in `layers.ts`. */

export type Context = {
  load: (id: string) => Promise<Result>;
  /** How a result was calculated and what it was read from, for what its missing months mean. */
  proof?: (id: string) => Proof;
  /** What the person wrote in this conversation, in order. */
  messages: readonly string[];
  labels: Record<string, SourceLabels>;
  /** Puts names in place of aliases. */
  reveal: (text: string) => string;
  /** Today, `AAAA-MM-DD`, in the school's time. */
  today: string;
};
export type Adjusted = { from: number; to: number };
export type Setting = Context & { axis: Axis; adjusted: Adjusted[] };
export type Draft = {
  layer: DrawnLayer;
  /** Null for a goal said without a unit, which takes the panel's. */
  measure: Measure | null;
  focus: string | null;
  /** The periods read for it, which tell a month without records from one nobody read. */
  read: readonly Bounds[];
  /** Whether a month left out of it is a zero. */
  counted: boolean;
  /** The columns of both axes, in words. */
  names?: { across: string; up: string };
  /** The words of each place on the axis. */
  places: Map<Key, string>;
};

type SeriesLayer = Extract<Layer, { split: string | null }>;
type BandLayer = Extract<Layer, { mark: "band" }>;
type GoalLayer = Extract<Layer, { mark: "goal" }>;

const maxSeries = 8;
const textLimit = 160;
const maxShift = 60;

export function oneLine(text: string): boolean {
  return Boolean(text.trim()) && text.length <= textLimit && !/[\r\n<>]/u.test(text);
}
function requireColumns(
  { id, result }: { id: string; result: Result },
  { any, numeric }: { any: readonly string[]; numeric: readonly string[] },
): void {
  const names = result.columns.map((column) => column.name);
  const missing = [...any, ...numeric].find((name) => !names.includes(name));
  requirePart(
    missing === undefined,
    `coluna inexistente em ${id}: ${missing ?? ""}. Disponíveis: ${names.join(", ")}.`,
  );
  const wrong = numeric.find(
    (name) => result.columns.find((column) => column.name === name)?.type !== "number",
  );
  requirePart(wrong === undefined, `${wrong ?? ""} precisa ser numérica.`);
  requirePart(!result.cut && result.total === result.rows.length, "use um resultado completo.");
  requirePart(result.rows.length > 0, `${id} está vazio.`);
}

/** A column in the words of the screen; one a calculation made is read from its own name. */
function headingOf(
  column: string,
  { result, labels }: { result: Result } & Pick<Context, "labels">,
): string {
  const known = result.columns.find((item) => item.name === column);
  return (known && shownColumn(known, { result, labels }).label) ?? column;
}

/** A cell in the words of the screen. */
export function wordOf(
  { value, column, result }: { value: Cell | undefined; column: string; result: Result },
  { labels, reveal }: Pick<Context, "labels" | "reveal">,
): string {
  if (value === null || value === undefined) return "—";
  const known = result.columns.find((item) => item.name === column);
  const shown = known ? shownColumn(known, { result, labels }) : undefined;
  return reveal(wordFor(String(value), shown?.values));
}

function originsOf(result: Result, { labels, reveal }: Context): Origin[] {
  const reads = result.coverage ?? [{ id: "", name: result.name, filters: result.filters }];
  return reads.map(({ name, filters }) => {
    const source = labels[name];
    const { de, ate, ...rest } = filters;
    return {
      subject: source?.subject ?? name,
      from: typeof de === "string" ? de : null,
      to: typeof ate === "string" ? ate : null,
      filters: Object.entries(rest)
        .filter(([, value]) => value !== null && typeof value !== "object")
        .map(([column, value]) => {
          const shown = source?.columns[column];
          const word = typeof value === "boolean" ? (value ? "sim" : "não") : String(value);
          return `${shown?.label ?? column}: ${reveal(wordFor(word, shown?.values))}`;
        }),
    };
  });
}

function checkShift(shift: number | null, axis: Axis): number {
  if (shift === null || shift === 0) return 0;
  requirePart(axis === "month", "shift só vale com axis=month.");
  requirePart(
    Number.isInteger(shift) && Math.abs(shift) <= maxShift,
    "shift é um número inteiro de meses.",
  );
  return shift;
}

function wordsOf(
  placed: readonly Placed[],
  { x, result, setting }: { x: string; result: Result; setting: Setting },
): Map<Key, string> {
  return new Map(
    placed.map(({ row, x: key, from }) => [
      key,
      // A shifted row is at a month that is not its own.
      from ? String(key) : wordOf({ value: row[x], column: x, result }, setting),
    ]),
  );
}

type Placed = { row: Row; x: Key; from?: string };
function place(
  { result, x, shift }: { result: Result; x: string; shift: number | null },
  axis: Axis,
): Placed[] {
  const months = checkShift(shift, axis);
  return result.rows.map((row) => {
    const key = keyOf(row[x], axis);
    requirePart(key !== null, `${x} não serve para axis=${axis} em todas as linhas.`);
    if (months === 0) return { row, x: key };
    return { row, x: shiftMonth(String(key), months), from: String(key) };
  });
}
function requireOnce(placed: readonly Placed[], hint: string): void {
  requirePart(new Set(placed.map(({ x }) => x)).size === placed.length, hint);
}
function valueAt(row: Row, { column, factor }: { column: string; factor: number }): number | null {
  const value = row[column];
  return typeof value === "number" && Number.isFinite(value) ? value * factor : null;
}

function checkSeries(layer: SeriesLayer, { result, axis }: { result: Result; axis: Axis }): void {
  const { mark, result: id, x, y, split, stack, label, focus } = layer;
  const named = [x, ...(split ? [split] : []), ...(label ? [label] : [])];
  const flag = focus && !focus.startsWith("@") ? [focus] : [];
  requireColumns({ id, result }, { any: [...named, ...flag], numeric: [y] });
  requirePart(
    !focus?.startsWith("@") || ["@max", "@min", "@last", "@goal"].includes(focus),
    "focus aceita @max, @min, @last, @goal ou uma coluna.",
  );
  requirePart(
    axis !== "number" || mark === "point" || mark === "line",
    "axis=number aceita só point e line.",
  );
  requirePart(
    !stack || ((mark === "bar" || mark === "area") && additiveColumns(result).includes(y)),
    "só empilhe bar ou area de medidas que se somam.",
  );
}

/** The layer's rows as one series, or as one for each value of its split. */
function seriesOf(
  layer: SeriesLayer,
  { result, setting }: { result: Result; setting: Setting },
): Draft[] {
  checkSeries(layer, { result, axis: setting.axis });
  const { mark, x, y, split, stack, label, focus } = layer;
  const measure = measureOf(result, y);
  const groups = new Map<string, Placed[]>();
  for (const item of place({ result, x, shift: layer.shift }, setting.axis)) {
    const name = split
      ? wordOf({ value: item.row[split], column: split, result }, setting)
      : layer.name;
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  requirePart(groups.size <= maxSeries, "split admite até 8 valores.");
  const named = { result, labels: setting.labels };
  const names = { across: headingOf(x, named), up: headingOf(y, named) };
  const proof = setting.proof?.(layer.result) ?? { call: undefined, source: undefined };
  const counted = !split && countsEvents(result, { x, y, proof });
  const shared = { measure, focus, names, counted, read: periodsOf(result) };
  const origins = originsOf(result, setting);
  return [...groups].map(([name, placed]) => {
    if (mark !== "point" || setting.axis !== "number")
      requireOnce(placed, `${x} se repete em ${layer.result}. Agrupe por ${x} ou use split.`);
    const points = placed.map(({ row, x: key, from }): Point => {
      const told = label ? wordOf({ value: row[label], column: label, result }, setting) : null;
      return {
        x: key,
        ["y"]: valueAt(row, { column: y, factor: measure.factor }),
        ...(from ? { from } : {}),
        ...(told && told !== "—" && label !== y ? { label: told } : {}),
        ...(focus && !focus.startsWith("@") && truthy(row[focus]) ? { strong: true } : {}),
      };
    });
    const shifted = Boolean(layer.shift);
    const places = wordsOf(placed, { x, result, setting });
    return { ...shared, places, layer: { mark, name, stack, shifted, points, origins } };
  });
}
function truthy(value: Cell | undefined): boolean {
  return value === true || value === 1;
}

function bandOf(
  layer: BandLayer,
  { result, setting }: { result: Result; setting: Setting },
): Draft {
  const { result: id, x, low, high, name, shift } = layer;
  requirePart(setting.axis !== "number", "band exige um eixo de mês, dia ou categoria.");
  requireColumns({ id, result }, { any: [x], numeric: [low, high] });
  const measure = measureOf(result, low);
  requirePart(
    measure.unit === measureOf(result, high).unit,
    "low e high precisam da mesma unidade.",
  );
  const placed = place({ result, x, shift }, setting.axis);
  requireOnce(placed, `${x} se repete em ${id}. Agrupe por ${x}.`);
  const points = placed.map(({ row, x: key, from }) => ({
    x: key,
    low: valueAt(row, { column: low, factor: measure.factor }),
    high: valueAt(row, { column: high, factor: measure.factor }),
    ...(from ? { from } : {}),
  }));
  requirePart(
    points.every((point) => point.low === null || point.high === null || point.low <= point.high),
    "low precisa ser menor que high.",
  );
  const origins = originsOf(result, setting);
  return {
    layer: { mark: "band", name, shifted: Boolean(shift), points, origins },
    measure,
    focus: null,
    counted: false,
    read: periodsOf(result),
    places: wordsOf(placed, { x, result, setting }),
  };
}

const LEVEL = { focus: null, counted: false, read: [], places: new Map<Key, string>() };

function ruleOf(
  layer: Extract<Layer, { mark: "rule" }>,
  { result, setting }: { result: Result; setting: Setting },
): Draft {
  requireColumns({ id: layer.result, result }, { any: [], numeric: [layer.y] });
  // A mean repeated at every month is the same level written many times.
  const level = flat(result.rows, layer.y);
  requirePart(level !== null, "rule exige um valor só: uma linha, ou o mesmo valor em todas.");
  const measure = measureOf(result, layer.y);
  const value = level * measure.factor;
  const origins = originsOf(result, setting);
  return { layer: { mark: "rule", name: layer.name, value, origins }, measure, ...LEVEL };
}
function goalOf({ said, name }: GoalLayer, { messages }: Context): Draft {
  const goal = spokenGoal(said, messages);
  if (typeof goal === "string") throw new PartError(goal);
  const measure = goal.kind
    ? { kind: goal.kind, unit: goal.kind === "money" ? "reais" : "%", factor: 1 }
    : null;
  return { layer: { mark: "goal", name, value: goal.value, origins: [] }, measure, ...LEVEL };
}

const monthWidth = 7;
/** The result with its mean of months taken without the one under way, when it is one. */
async function withWholeMonths(
  { result: id, y }: { result: string; y: string },
  { result, setting }: { result: Result; setting: Setting },
): Promise<Result> {
  const proof = setting.proof?.(id);
  if (setting.axis !== "month" || !proof) return result;
  const current = setting.today.slice(0, monthWidth);
  const to = await meanOfWholeMonths(result, { y, proof, current });
  if (to === null) return result;
  const { factor } = measureOf(result, y);
  setting.adjusted.push({ from: Number(result.rows[0]?.[y]) * factor, to: to * factor });
  return { ...result, rows: result.rows.map((row) => ({ ...row, [y]: to })) };
}

export async function draftsOf(layer: Layer, setting: Setting): Promise<Draft[]> {
  requirePart(oneLine(layer.name), "dê à camada um nome de uma linha.");
  if (layer.mark === "goal") return [goalOf(layer, setting)];
  const loaded = await setting.load(layer.result);
  if (layer.mark === "band") return [bandOf(layer, { result: loaded, setting })];
  const result = await withWholeMonths(layer, { result: loaded, setting });
  if (layer.mark === "rule") return [ruleOf(layer, { result, setting })];
  return seriesOf(layer, { result, setting });
}
