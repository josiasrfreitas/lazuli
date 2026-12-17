import { z } from "zod/v4";
import type { AnswerPart, ChartForm } from "./answer.js";
import { units } from "./calculation/units.js";
import type { Cell, Result, Row } from "./result.js";

type Chart = Extract<AnswerPart, { type: "chart" }>;
export const timeRequired =
  "Para mostrar a evolução, preciso de uma data ou mês para cada valor. Posso comparar as categorias em barras.";
const maxCellsPerAxis = 24;
const minLinePoints = 3,
  maxExtra = 3,
  maxCategories = 8,
  minSlices = 2;
const day = z.iso.date();
function temporal(rows: Row[], chart: Pick<Chart, "x">): boolean {
  return rows.every((row) => {
    const value = row[chart.x];
    return (
      typeof value === "string" &&
      (/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(value) || day.safeParse(value).success)
    );
  });
}

export function legacyForm(rows: Row[], chart: Pick<Chart, "x">): ChartForm {
  return rows.length >= minLinePoints && temporal(rows, chart) ? "line" : "bar";
}

export function chartColumns(chart: Chart): string[] {
  return [chart.x, chart.y, ...chart.extra, ...(chart.split === null ? [] : [chart.split])];
}

function slices(chart: Chart, rows: Row[]): string | undefined {
  if (chart.split !== null || chart.extra.length > 0)
    return "ring e pie usam apenas x e y. Use extra=[] e split=null.";
  const categories = new Set(rows.map((row) => row[chart.x]));
  const top = chart.style?.top ?? categories.size;
  const count = top < categories.size ? top + 1 : categories.size;
  if (count < minSlices || count > maxCategories || categories.size !== rows.length)
    return "ring e pie exigem de 2 a 8 categorias distintas. Agrupe por x ou use barras.";
  return sliceTotal(chart, rows);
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

function series(chart: Chart, rows: Row[]): string | undefined {
  const { extra, form } = chart;
  if (chart.split === null) {
    if (["stacked", "stacked-100"].includes(form) && extra.length === 0)
      return form + " exige split ou extra. Para uma medida simples use bar.";
    return;
  }
  if (extra.length > 0) return "use split ou extra, nunca os dois juntos.";
  const limit = form === "heatmap" ? maxCellsPerAxis : maxCategories;
  const categories = new Set<Cell | undefined>();
  const pairs = new Set<string>();
  for (const row of rows) {
    const category = row[chart.split];
    categories.add(category);
    if (categories.size > limit)
      return "split admite até " + limit + " valores. Restrinja as séries ou retire split.";
    const pair = JSON.stringify([row[chart.x], category]);
    if (pairs.has(pair)) return "par x e split repetido. Agrupe por x e split antes de desenhar.";
    pairs.add(pair);
  }
  return;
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
  if (["ring", "pie"].includes(chart.form)) return slices(chart, rows);
  if (["line", "area"].includes(chart.form) && !temporal(rows, chart)) return timeRequired;
  return formProblem(chart, rows) ?? series(chart, rows);
}

function formProblem(chart: Chart, rows: Row[]): string | undefined {
  if (chart.form === "combo" && (chart.extra.length !== 1 || chart.split !== null))
    return "combo exige y para barras e uma medida em extra para a linha, sem split.";
  if (
    chart.form === "heatmap" &&
    (chart.split === null || new Set(rows.map((row) => row[chart.x])).size > maxCellsPerAxis)
  )
    return "heatmap exige split e até 24 valores em cada eixo.";
  if (chart.form === "heatmap" && rows.some((row) => !Number.isFinite(row[chart.y])))
    return "heatmap exige um valor numérico por célula.";
  if (chart.form === "stacked-100") return normalizedProblem(chart, rows);
  return;
}
function normalizedProblem(chart: Chart, rows: Row[]): string | undefined {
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
