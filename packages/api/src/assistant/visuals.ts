import { ASSISTANT_LARGEST_PAGE } from "@lazuli/validators";
import {
  foldedSeries,
  shareProblem,
  dividesOneMeasure,
  temporal,
  type PieceProblem,
} from "./chart.js";
import { cutShort, partialResult, sumProblem } from "./summable.js";
import type { AnswerPart, ChartStyle, NumberValue } from "./answer.js";
import { metric, round } from "./calculation/metrics.js";
import { measures, sameUnit, units } from "./calculation/units.js";
import type { NumberRequest } from "./part-schema.js";
import { limit as maxChartRows } from "./sources/contract.js";
import type { Result } from "./result.js";

type Table = Extract<AnswerPart, { type: "table" }>;
type Chart = Extract<AnswerPart, { type: "chart" }>;
const maxItems = 4,
  maxRows = ASSISTANT_LARGEST_PAGE,
  maxHighlights = 3,
  labelLimit = 160;
export class PartError extends Error {
  constructor(readonly problem: PieceProblem) {
    super(problem.text);
  }
}
/** A reason in words alone is about the style, which is most of what is checked here. */
export function requirePart(valid: boolean, reason: string | PieceProblem): asserts valid {
  if (valid) return;
  throw new PartError(typeof reason === "string" ? { code: "piece_style", text: reason } : reason);
}
function oneLine(text: string): boolean {
  return Boolean(text.trim()) && text.length <= labelLimit && !/[\r\n<>]/u.test(text);
}

function values(result: Result, name: string): number[] {
  requirePart(!result.cut && result.total === result.rows.length, {
    code: "piece_partial_result",
    text: "use um resultado completo.",
  });
  return result.rows.map((row) => {
    const value = row[name];
    requirePart(
      typeof value === "number" && Number.isFinite(value),
      "use uma medida numérica sem valores ausentes.",
    );
    return value;
  });
}
function checked(operation: () => number): number {
  try {
    return round(operation());
  } catch {
    throw new PartError({
      code: "piece_numbers",
      text: "cálculo fora do intervalo exato. Restrinja o resultado.",
    });
  }
}
function aggregate(data: number[], op: "avg" | "sum"): number {
  const measure = metric(op + ":value", ["value"]);
  return checked(() => measure(data.map((value) => ({ value }))) ?? 0);
}
function sum(result: Result, name: string): number {
  const problem = sumProblem(result, name);
  if (problem) throw new PartError(problem);
  return aggregate(values(result, name), "sum");
}
function validSize(size: number | null, max: number): boolean {
  return size === null || (Number.isInteger(size) && size >= 1 && size <= max);
}
export function tableProjection(piece: Table, result: Result): Table {
  const { style, columns } = piece;
  if (!style) return piece;
  const { bars, totals, sort, emphasis, groupBy, rows } = style;
  requirePart(validSize(rows, maxRows), "use rows de 1 a 25 ou null.");
  const fields = [...bars, ...totals, sort?.column, emphasis, groupBy];
  requirePart(
    fields.every((name) => name === null || name === undefined || columns.includes(name)),
    "use no estilo apenas colunas da tabela: " + columns.join(", ") + ".",
  );
  requirePart(
    new Set(bars).size === bars.length && new Set(totals).size === totals.length,
    "não repita colunas em bars ou totals.",
  );
  const numeric = new Set(
    result.columns.filter((column) => column.type === "number").map((column) => column.name),
  );
  requirePart(
    [...bars, ...totals].every((name) => numeric.has(name)),
    "bars e totals exigem colunas numéricas.",
  );
  if (totals.length === 0) return piece;
  return {
    ...piece,
    totalValues: Object.fromEntries(totals.map((name) => [name, sum(result, name)])),
  };
}
function reference(data: number[], operation: "mean" | "median"): number {
  if (operation === "mean") return aggregate(data, "avg");
  data.sort((left, right) => left - right);
  const middle = Math.floor(data.length / 2);
  return data.length % 2 === 1
    ? data[middle]!
    : checked(() => data[middle - 1]! / 2 + data[middle]! / 2);
}

const statuses = new Set(["PAID", "OVERDUE", "DUE_THIS_MONTH", "UPCOMING", "WAIVED"]);
function statusAxis(piece: Chart, result: Result): boolean {
  const axis = piece.split ?? piece.x;
  if (!/^(?:r\d+_)?situacao$/u.test(axis)) return false;
  return result.rows.every((row) => statuses.has(String(row[axis])));
}
/** A form read from left to right as time goes by: it has no order to choose nor tail to add up. */
function runsInTime(piece: Chart, { rows }: Result): boolean {
  return ["line", "area", "combo"].includes(piece.form) && temporal(rows, piece);
}
/** Checks that a chart can be sorted and cut as asked, with what is cut added up. */
function requireOrder(
  piece: Chart,
  { result, style, points }: { result: Result; style: ChartStyle; points: number },
): void {
  const { top, sort } = style;
  requirePart(
    !runsInTime(piece, result) || (top === null && !sort.startsWith("value")),
    "line, area e combo no tempo mostram todos os períodos em ordem. Use top=null e sort=as-given, ou bar para destacar os maiores.",
  );
  if (top !== null && top < points) {
    requirePart(
      result.rows.length <= maxChartRows,
      "agrupe antes de usar top para incluir todas as categorias em Outros.",
    );
    for (const name of [piece.y, ...piece.extra]) sum(result, name);
  }
}
const percentages = new Set(["%", "percent", "ratio"]);
/** A measure already in percent is written as it is: it has no other share to give. */
function requireShares(piece: Chart, result: Result): void {
  const { labels } = piece.style!;
  const unit = units(result.columns).get(piece.y) ?? "";
  if (!["percent", "both"].includes(labels) || percentages.has(unit)) return;
  requirePart(
    piece.form !== "stacked" || piece.extra.length === 0 || dividesOneMeasure(piece, result),
    {
      code: "chart_shares",
      text:
        "labels=" +
        labels +
        " em stacked exige uma só medida dividida por split. Use labels=value.",
    },
  );
  const problem = shareProblem(piece, result);
  if (problem)
    throw new PartError({
      ...problem,
      text: "labels=" + labels + " escreve a parte de um total. " + problem.text,
    });
}
/** The totals every share is written over. Without them, the screen offers and writes none. */
function measureTotals(piece: Chart, result: Result): Pick<Chart, "measureTotals"> {
  // An old pile opens as it was answered, but gets no total that was never proven.
  const { vouched, ...own } = result;
  const round = piece.form === "ring" || piece.form === "pie";
  if (shareProblem(piece, vouched && round ? result : own)) return {};
  const totals = [piece.y, ...piece.extra].map((name) => {
    const known = result.rows.map((row) => row[name]).filter((value) => typeof value === "number");
    return [name, aggregate(known, "sum")] as const;
  });
  return { measureTotals: Object.fromEntries(totals) };
}
export function chartProjection(piece: Chart, result: Result): Chart {
  const folded = foldedSeries(piece, result);
  return {
    ...styledChart(piece, result),
    ...measureTotals(piece, result),
    ...(folded ? { foldedSeries: folded } : {}),
  };
}
function styledChart(piece: Chart, result: Result): Chart {
  const { style } = piece;
  if (!style) return piece;
  const { highlight, subtitle, top, palette } = style;
  requirePart(
    subtitle === null || oneLine(subtitle),
    "use uma linha de subtítulo de até 160 caracteres.",
  );
  requirePart(
    highlight.length <= maxHighlights && new Set(highlight).size === highlight.length,
    "destaque até 3 categorias distintas.",
  );
  const categories = new Set(result.rows.map((row) => String(row[piece.x])));
  requirePart(
    highlight.every((label) => categories.has(label)),
    "destaque apenas categorias existentes em x.",
  );
  requirePart(
    palette !== "status" || statusAxis(piece, result),
    "status exige situações de pagamento em x ou split. Use categorical.",
  );
  // Without a split each row is a point, even when a category comes twice.
  const points = piece.split === null ? result.rows.length : categories.size;
  requirePart(
    validSize(top, points),
    "top deve ser inteiro positivo até o número de categorias ou null.",
  );
  requireOrder(piece, { result, style, points });
  requireShares(piece, result);
  if (!style.reference) return piece;
  requirePart(!cutShort(result), { code: "piece_partial_result", text: partialResult });
  return { ...piece, referenceValue: reference(values(result, piece.y), style.reference) };
}

type Load = (id: string) => Promise<Result>;
async function measure(
  request: Omit<NumberValue, "value" | "unit">,
  load: Load,
): Promise<NumberValue> {
  const { result, column, label } = request;
  requirePart(oneLine(label), "use rótulo de uma linha com até 160 caracteres.");
  const source = await load(result);
  requirePart(source.rows.length === 1 && source.total === 1 && !source.cut, {
    code: "piece_numbers",
    text: "cada número exige resultado de uma linha. Agregue com calcular.",
  });
  requirePart(
    source.columns.some((item) => item.name === column && item.type === "number"),
    {
      code: "piece_unknown_column",
      text:
        "use coluna numérica existente em " +
        result +
        ": " +
        source.columns
          .filter((item) => item.type === "number")
          .map((item) => item.name)
          .join(", ") +
        ".",
    },
  );
  const value = values(source, column)[0]!;
  return { result, column, label, value, unit: units(source.columns).get(column) ?? null };
}
async function comparable(
  { compare, ...request }: NumberRequest["items"][number],
  load: Load,
): Promise<boolean> {
  if (!compare) return true;
  const unit = async ({
    result,
    column,
  }: Pick<NumberValue, "result" | "column">): Promise<string | undefined> =>
    measures(await load(result)).get(column);
  return sameUnit(await unit(request), await unit(compare));
}
export async function numbers(piece: NumberRequest, load: Load): Promise<AnswerPart> {
  requirePart(piece.items.length > 0 && piece.items.length <= maxItems, {
    code: "piece_numbers",
    text: "use de 1 a 4 números.",
  });
  const items = [];
  for (const request of piece.items) {
    const current = await measure(request, load);
    const compare = request.compare ? await measure(request.compare, load) : null;
    requirePart(!compare || (await comparable(request, load)), {
      code: "piece_mixed_units",
      text: "compare apenas medidas com a mesma unidade comprovada. Calcule as duas com sum, count ou avg da mesma medida em group, ou use compare=null.",
    });
    const difference = compare ? checked(() => current.value - compare.value) : null;

    items.push({ ...current, compare, difference });
  }
  return { ...piece, items };
}
