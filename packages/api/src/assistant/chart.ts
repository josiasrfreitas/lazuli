import { namesCrowd, sharesOneWhole } from "@lazuli/domain";
import { z } from "zod/v4";
import type { AnswerPart, ChartForm } from "./answer.js";
import { units } from "./calculation/units.js";
import type { Cell, Result, Row } from "./result.js";
import { sumProblem } from "./summable.js";
import { limit as maxRows } from "./sources/contract.js";

type Chart = Extract<AnswerPart, { type: "chart" }>;
type Visual = Chart | Extract<AnswerPart, { type: "table" }>;
export const timeRequired =
  "Para mostrar a evolução, preciso de uma data ou mês para cada valor. Posso comparar as categorias em barras.";
const maxCellsPerAxis = 24;
export const maxCategories = 8;
const minLinePoints = 3,
  maxExtra = 3,
  minSlices = 2;
const day = z.iso.date();
export function temporal(rows: Row[], chart: Pick<Chart, "x">): boolean {
  return rows.every((row) => {
    const value = row[chart.x];
    return (
      typeof value === "string" &&
      (/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(value) || day.safeParse(value).success)
    );
  });
}

export function legacyForm(rows: Row[], chart: Pick<Chart, "x">): ChartForm {
  if (temporal(rows, chart))
    return rows.length >= minLinePoints && !repeats(rows, chart) ? "line" : "bar";
  return namesCrowd(rows.map((row) => String(row[chart.x]))) ? "bar-horizontal" : "bar";
}
function repeats(rows: Row[], chart: Pick<Chart, "x">): boolean {
  return new Set(rows.map((row) => row[chart.x])).size < rows.length;
}

export function chartColumns(chart: Chart): string[] {
  return [chart.x, chart.y, ...chart.extra, ...(chart.split === null ? [] : [chart.split])];
}

function slices(chart: Chart, result: Result): string | undefined {
  if (chart.split !== null || chart.extra.length > 0)
    return "ring e pie usam apenas x e y. Use extra=[] e split=null.";
  const { rows, columns } = result;
  if (!fewSlices(chart, rows))
    return "ring e pie exigem de 2 a 8 categorias distintas. Agrupe por x ou use barras.";
  const problem = sumProblem(result, chart.y);
  if (problem) return "ring e pie dividem um total. " + problem;
  return sliceTotal(chart, rows) ?? sliceShares(chart, { rows, columns });
}

/** Each category once, and as many as one tells apart, "Outros" included. */
function fewSlices(chart: Chart, rows: Row[]): boolean {
  const categories = new Set(rows.map((row) => row[chart.x]));
  const top = chart.style?.top ?? categories.size;
  const count = top < categories.size ? top + 1 : categories.size;
  return count >= minSlices && count <= maxCategories && categories.size === rows.length;
}

function sliceShares(
  chart: Chart,
  { rows, columns }: Pick<Result, "rows" | "columns">,
): string | undefined {
  const measure = { name: chart.y, unit: units(columns).get(chart.y) };
  const values = rows.map((row) => Number(row[chart.y]));
  return sharesOneWhole(measure, values)
    ? undefined
    : "ring e pie mostram partes de um mesmo total, e estes percentuais não somam 100%. Use barras.";
}

function sliceTotal(chart: Chart, rows: Row[]): string | undefined {
  let sum = 0;
  for (const row of rows) {
    const value = row[chart.y];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
      return "ring e pie exigem valores não negativos. Use barras.";
    sum += value;
  }
  return sum > 0 ? undefined : "ring e pie exigem soma maior que zero. Use barras.";
}

function series(chart: Chart, result: Result): string | undefined {
  const { extra, form } = chart;
  const { rows } = result;
  if (chart.split === null) {
    if (["stacked", "stacked-100"].includes(form) && extra.length === 0)
      return form + " exige split ou extra. Para uma medida simples use bar.";
    return;
  }
  if (extra.length > 0) return "use split ou extra, nunca os dois juntos.";
  const pairs = new Set<string>();
  for (const row of rows) {
    const pair = JSON.stringify([row[chart.x], row[chart.split]]);
    if (pairs.has(pair)) return "par x e split repetido. Agrupe por x e split antes de desenhar.";
    pairs.add(pair);
  }
  const limit = form === "heatmap" ? maxCellsPerAxis : maxCategories;
  if (seriesCount(chart, rows) <= limit || foldedSeries(chart, result)) return;
  return "split admite até " + limit + " valores. Restrinja as séries ou retire split.";
}
const namedSeries = maxCategories - 1;
export function seriesCount({ split }: Chart, rows: Row[]): number {
  return split === null ? 1 : new Set(rows.map((row) => row[split] ?? null)).size;
}
/** Past the series one can tell apart, the largest keep their names and the rest is added up. */
export function foldedSeries(chart: Chart, result: Result): Chart["foldedSeries"] {
  const total = seriesCount(chart, result.rows);
  if (chart.form === "heatmap" || total <= maxCategories || shareProblem(chart, result)) return;
  return { shown: namedSeries, total };
}

/** A combo whose line repeats its bars has one measure, however the repetition was written. */
export function withoutEcho(piece: Visual): Visual {
  if (piece.type !== "chart" || piece.form !== "combo") return piece;
  return { ...piece, extra: piece.extra.filter((name) => name !== piece.y) };
}

export function chartProblem(chart: Chart, result: Result): string | undefined {
  const { rows, columns } = result;
  if (rows.length === 0) return "o resultado está vazio.";
  if (chart.extra.length > maxExtra) return "use até 3 medidas em extra.";
  const numeric = new Set(
    columns.filter((column) => column.type === "number").map((column) => column.name),
  );
  if (!numeric.has(chart.y)) return "o eixo y precisa ser numérico.";
  if (chart.extra.some((name) => !numeric.has(name)))
    return "use apenas medidas numéricas em extra.";
  const measures = units(columns);
  if (chart.extra.some((name) => measures.get(name) !== measures.get(chart.y)))
    return "use medidas de extra na mesma unidade de y.";
  // A form with a rule of its own for an empty value says it better.
  const problem = formProblem(chart, result);
  if (problem) return problem;
  if (blank(chart, rows)) return "não há nenhum valor para desenhar nestas medidas.";
  if (["ring", "pie"].includes(chart.form)) return slices(chart, result);
  return series(chart, result);
}

function formProblem(chart: Chart, result: Result): string | undefined {
  const { rows } = result;
  if (["line", "area"].includes(chart.form)) return timeline(chart, rows);
  if (chart.form === "combo" && (chart.extra.length > 1 || chart.split !== null))
    return "combo exige y para barras e, para a linha, uma medida em extra ou extra=[] para repetir y, sem split.";
  if (chart.form === "heatmap") return heatProblem(chart, rows);
  if (chart.form === "stacked-100") return normalizedProblem(chart, result);
  return;
}
function heatProblem(chart: Chart, rows: Row[]): string | undefined {
  if (chart.split === null || new Set(rows.map((row) => row[chart.x])).size > maxCellsPerAxis)
    return "heatmap exige split e até 24 valores em cada eixo.";
  if (rows.some((row) => !Number.isFinite(row[chart.y])))
    return "heatmap exige um valor numérico por célula.";
  return;
}
/** Why the parts of each category, or the rows of the whole, cannot be written as shares. */
export function shareProblem(chart: Chart, result: Result): string | undefined {
  // The screen reads this many rows; past them a category could arrive incomplete.
  if (chart.split !== null && result.rows.length > maxRows)
    return "agrupe antes de calcular a parte de cada categoria.";
  for (const name of [chart.y, ...chart.extra]) {
    const problem = sumProblem(result, name);
    if (problem) return problem;
  }
  return;
}
function normalizedProblem(chart: Chart, result: Result): string | undefined {
  const problem = shareProblem(chart, result);
  if (problem) return "stacked-100 divide um total. " + problem;
  const { rows } = result;
  const totals = new Map<Cell | undefined, number>();
  for (const row of rows) {
    for (const name of [chart.y, ...chart.extra]) {
      const value = row[name];
      if (typeof value !== "number" || value < 0) return "stacked-100 exige medidas não negativas.";
      const category = row[chart.x];
      totals.set(category, (totals.get(category) ?? 0) + value);
    }
  }
  if ([...totals.values()].includes(0)) return "stacked-100 exige soma positiva em cada categoria.";
  return;
}
function timeline(chart: Chart, rows: Row[]): string | undefined {
  if (!temporal(rows, chart)) return timeRequired;
  if (chart.split === null && repeats(rows, chart))
    return "line e area exigem cada data ou mês uma vez em x. Agrupe por x ou separe com split.";
  return;
}
function blank(chart: Chart, rows: Row[]): boolean {
  return rows.every((row) =>
    [chart.y, ...chart.extra].every((name) => !Number.isFinite(row[name])),
  );
}
