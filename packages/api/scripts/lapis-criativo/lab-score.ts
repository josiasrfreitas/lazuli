import type { AnswerPart } from "../../src/assistant/answer.js";
import type { Results } from "../../src/assistant/result.js";
import type { DrawnChart } from "./layers-drawn.js";

/* Which of the right numbers the person can see: in a chart, a table, an indicator or the text. */

const CLOSE = 0.011;
const WRITTEN = /-?\d{1,3}(?:\.\d{3})+(?:,\d+)?|-?\d+(?:,\d+)?/gu;

export function isDrawn(part: AnswerPart | DrawnChart): part is DrawnChart {
  return "panels" in part;
}
function inLayers({ panels }: DrawnChart): number[] {
  return panels.flatMap(({ layers }) =>
    layers.flatMap((layer) => {
      if ("value" in layer) return [layer.value];
      if (layer.mark === "band")
        return layer.points.flatMap(({ low, high }) => [low ?? Number.NaN, high ?? Number.NaN]);
      return layer.points.map(({ y }) => y ?? Number.NaN);
    }),
  );
}
function inPart(part: AnswerPart, results: Results): number[] {
  if (part.type === "text")
    return (part.text.match(WRITTEN) ?? []).map((text) =>
      Number(text.replaceAll(".", "").replace(",", ".")),
    );
  if (part.type === "numbers")
    return part.items.flatMap((item) => [item.value, item.compare?.value ?? Number.NaN]);
  const columns =
    part.type === "table" ? part.columns : [part.y, ...("extra" in part ? part.extra : [])];
  const reference = part.type === "chart" && part.referenceValue ? [part.referenceValue] : [];
  const rows = results.get(part.result)?.rows ?? [];
  return [...reference, ...rows.flatMap((row) => columns.map((name) => Number(row[name])))];
}

/** How many of the right numbers are on the screen. */
export function found(
  truth: readonly number[],
  { parts, results }: { parts: readonly (AnswerPart | DrawnChart | null)[]; results: Results },
): { right: number; of: number } {
  const seen = parts.flatMap((part) => {
    if (!part) return [];
    return isDrawn(part) ? inLayers(part) : inPart(part, results);
  });
  const right = truth.filter((value) => seen.some((one) => Math.abs(one - value) < CLOSE)).length;
  return { right, of: truth.length };
}
export function shapeOf(part: AnswerPart | DrawnChart | null): string {
  if (!part) return "recusada";
  if (!isDrawn(part))
    return part.type === "chart" ? `gráfico ${"form" in part ? part.form : ""}` : part.type;
  return `camadas [${part.panels.map(({ layers }) => layers.map(({ mark }) => mark).join("+")).join(" | ")}]`;
}
