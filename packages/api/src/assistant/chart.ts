import { namesCrowd, sharesOneWhole } from "@lazuli/domain";
import { z } from "zod/v4";
import type { AnswerPart, ChartForm } from "./answer.js";
import { units } from "./calculation/units.js";
import type { PieceCode } from "./codes.js";
import type { Cell, Result, Row } from "./result.js";

type Chart = Extract<AnswerPart, { type: "chart" }>;
export const timeRequired =
  "Para mostrar a evolução, preciso de uma data ou mês para cada valor. Posso comparar as categorias em barras.";
const minLinePoints = 3,
  maxExtra = 3,
  maxCategories = 8,
  minSlices = 2;
const day = z.iso.date();
/** Why a piece was refused: the code goes to the log and the text to the model. */
export type PieceProblem = { code: PieceCode; text: string };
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

function slices(chart: Chart, { rows, columns }: Result): PieceProblem | undefined {
  if (chart.split !== null || chart.extra.length > 0)
    return {
      code: "chart_slices",
      text: "ring e pie usam apenas x e y. Use extra=[] e split=null.",
    };
  const categories = new Set(rows.map((row) => row[chart.x]));
  if (
    categories.size < minSlices ||
    categories.size > maxCategories ||
    categories.size !== rows.length
  )
    return {
      code: "chart_slices",
      text: "ring e pie exigem de 2 a 8 categorias distintas. Agrupe por x ou use barras.",
    };
  const issue = sliceTotal(chart, rows);
  if (issue) return issue;
  const measure = { name: chart.y, unit: units(columns).get(chart.y) };
  if (
    !sharesOneWhole(
      measure,
      rows.map((row) => Number(row[chart.y])),
    )
  )
    return {
      code: "chart_slices",
      text: "ring e pie mostram partes de um mesmo total, e estes percentuais não somam 100%. Use barras.",
    };
  return;
}

function sliceTotal(chart: Chart, rows: Row[]): PieceProblem | undefined {
  let sum = 0;
  for (const row of rows) {
    const value = row[chart.y];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
      return { code: "chart_slices", text: "ring e pie exigem valores não negativos. Use barras." };
    sum += value;
  }
  return sum > 0
    ? undefined
    : { code: "chart_slices", text: "ring e pie exigem soma maior que zero. Use barras." };
}

function series(chart: Chart, rows: Row[]): PieceProblem | undefined {
  const { extra, form } = chart;
  if (chart.split === null) {
    if (form === "stacked" && extra.length === 0)
      return {
        code: "chart_series",
        text: "stacked exige split ou extra. Para uma medida simples use bar.",
      };
    return;
  }
  if (extra.length > 0)
    return { code: "chart_series", text: "use split ou extra, nunca os dois juntos." };
  const categories = new Set<Cell | undefined>();
  const pairs = new Set<string>();
  for (const row of rows) {
    const category = row[chart.split];
    categories.add(category);
    if (categories.size > maxCategories)
      return {
        code: "chart_series",
        text: "split admite até 8 valores. Restrinja as séries ou retire split.",
      };
    const pair = JSON.stringify([row[chart.x], category]);
    if (pairs.has(pair))
      return {
        code: "chart_series",
        text: "par x e split repetido. Agrupe por x e split antes de desenhar.",
      };
    pairs.add(pair);
  }
  return;
}

export function chartProblem(chart: Chart, result: Result): PieceProblem | undefined {
  const { rows, columns } = result;
  if (rows.length === 0) return { code: "chart_empty", text: "o resultado está vazio." };
  if (chart.extra.length > maxExtra)
    return { code: "chart_extra", text: "use até 3 medidas em extra." };
  const numeric = new Set(
    columns.filter((column) => column.type === "number").map((column) => column.name),
  );
  if (!numeric.has(chart.y))
    return { code: "chart_not_numeric", text: "o eixo y precisa ser numérico." };
  if (chart.extra.some((name) => !numeric.has(name)))
    return { code: "chart_not_numeric", text: "use apenas medidas numéricas em extra." };
  const measures = units(columns);
  if (chart.extra.some((name) => measures.get(name) !== measures.get(chart.y)))
    return { code: "chart_mixed_units", text: "use medidas de extra na mesma unidade de y." };
  if (blank(chart, rows))
    return { code: "chart_no_value", text: "não há nenhum valor para desenhar nestas medidas." };
  if (["ring", "pie"].includes(chart.form)) return slices(chart, result);
  if (["line", "area"].includes(chart.form)) return timeline(chart, rows) ?? series(chart, rows);
  return series(chart, rows);
}
function timeline(chart: Chart, rows: Row[]): PieceProblem | undefined {
  if (!temporal(rows, chart)) return { code: "chart_needs_time", text: timeRequired };
  if (chart.split === null && repeats(rows, chart))
    return {
      code: "chart_repeated_time",
      text: "line e area exigem cada data ou mês uma vez em x. Agrupe por x ou separe com split.",
    };
  return;
}
function blank(chart: Chart, rows: Row[]): boolean {
  return rows.every((row) =>
    [chart.y, ...chart.extra].every((name) => !Number.isFinite(row[name])),
  );
}
