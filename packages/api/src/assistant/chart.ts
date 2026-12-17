import { namesCrowd, sharesOneWhole } from "@lazuli/domain";
import { z } from "zod/v4";
import type { AnswerPart, ChartForm } from "./answer.js";
import { units } from "./calculation/units.js";
import type { Cell, Result, Row } from "./result.js";

type Chart = Extract<AnswerPart, { type: "chart" }>;
export const timeRequired =
  "Para mostrar a evolução, preciso de uma data ou mês para cada valor. Posso comparar as categorias em barras.";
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

function slices(chart: Chart, { rows, columns }: Result): string | undefined {
  if (chart.split !== null || chart.extra.length > 0)
    return "ring e pie usam apenas x e y. Use extra=[] e split=null.";
  const categories = new Set(rows.map((row) => row[chart.x]));
  if (
    categories.size < minSlices ||
    categories.size > maxCategories ||
    categories.size !== rows.length
  )
    return "ring e pie exigem de 2 a 8 categorias distintas. Agrupe por x ou use barras.";
  const issue = sliceTotal(chart, rows);
  if (issue) return issue;
  const measure = { name: chart.y, unit: units(columns).get(chart.y) };
  if (
    !sharesOneWhole(
      measure,
      rows.map((row) => Number(row[chart.y])),
    )
  )
    return "ring e pie mostram partes de um mesmo total, e estes percentuais não somam 100%. Use barras.";
  return;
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
    if (form === "stacked" && extra.length === 0)
      return "stacked exige split ou extra. Para uma medida simples use bar.";
    return;
  }
  if (extra.length > 0) return "use split ou extra, nunca os dois juntos.";
  const categories = new Set<Cell | undefined>();
  const pairs = new Set<string>();
  for (const row of rows) {
    const category = row[chart.split];
    categories.add(category);
    if (categories.size > maxCategories)
      return "split admite até 8 valores. Restrinja as séries ou retire split.";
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
  if (blank(chart, rows)) return "não há nenhum valor para desenhar nestas medidas.";
  if (["ring", "pie"].includes(chart.form)) return slices(chart, result);
  if (["line", "area"].includes(chart.form)) return timeline(chart, rows) ?? series(chart, rows);
  return series(chart, rows);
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
