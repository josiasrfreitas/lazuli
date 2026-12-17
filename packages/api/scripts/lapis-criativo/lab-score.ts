import type { AnswerPart, ResultWindow } from "../../src/assistant/answer.js";
import type { DrawnChart } from "./layers-drawn.js";

/*
 * Which of the right numbers the person can see: in a chart, a table, an indicator or the text. The
 * order does not matter, so people tied in the same amount may come in any.
 */

const CLOSE = 0.011;
const WRITTEN = /-?\d{1,3}(?:\.\d{3})+(?:,\d+)?|-?\d+(?:,\d+)?/gu;
const MONTHS =
  "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(
    " ",
  );

export type Truth = { name: string; accepted: boolean; values: number[]; months?: string[] };
/** `accepted: false` when what was found answers another question. */
export type Score = { right: number; of: number; reading: string; accepted: boolean };
type Part = AnswerPart | DrawnChart | null;
export type Seen = { parts: readonly Part[]; windows: readonly (ResultWindow | null)[] };

function isDrawn(part: AnswerPart | DrawnChart): part is DrawnChart {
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
function inPart(part: AnswerPart, window: ResultWindow | null): number[] {
  if (part.type === "text")
    return (part.text.match(WRITTEN) ?? []).map((text) =>
      Number(text.replaceAll(".", "").replace(",", ".")),
    );
  if (part.type === "numbers")
    return part.items.flatMap((item) => [item.value, item.compare?.value ?? Number.NaN]);
  const reference = part.type === "chart" && part.referenceValue ? [part.referenceValue] : [];
  const rows = window?.rows ?? [];
  return [
    ...reference,
    ...rows.flatMap((row) => Object.values(row).filter((cell) => typeof cell === "number")),
  ];
}

/** The months a sentence names, with the ones inside "de julho a novembro". */
function monthsIn(sentence: string): Set<number> {
  const words = sentence.toLowerCase();
  const named = MONTHS.flatMap((name, index) => (words.includes(name) ? [index + 1] : []));
  const all = new Set(named);
  const name = `(${MONTHS.join("|")})`;
  for (const [, from = "", to = ""] of words.matchAll(
    new RegExp(`${name} (?:a|até) ${name}`, "gu"),
  ))
    for (let month = MONTHS.indexOf(from); month <= MONTHS.indexOf(to); month++) all.add(month + 1);
  return all;
}
/** Whether the first sentence that names months names exactly these. */
function tellsMonths(parts: readonly Part[], months: readonly string[]): boolean {
  const text = parts
    .flatMap((part) => (part && !isDrawn(part) && part.type === "text" ? [part.text] : []))
    .join(" ");
  const told = text
    .split(/[.;!?](?:\s|$)/u)
    .map((sentence) => monthsIn(sentence))
    .find((found) => found.size > 0);
  const wanted = months.map((month) => Number(month.slice(-2)));
  return told?.size === wanted.length && wanted.every((month) => told.has(month));
}

/** The reading the answer is nearest to: a whole one first, and an accepted one before another. */
export function scoreOf(truths: readonly Truth[], { parts, windows }: Seen): Score | null {
  const seen = parts.flatMap((part, index) => {
    if (!part) return [];
    return isDrawn(part) ? inLayers(part) : inPart(part, windows[index] ?? null);
  });
  const scores = truths.map(({ name, accepted, values, months }): Score => {
    const of = values.length;
    if (months && tellsMonths(parts, months)) return { right: of, of, reading: name, accepted };
    const right = values.filter((value) =>
      seen.some((one) => Math.abs(one - value) < CLOSE),
    ).length;
    return { right, of, reading: name, accepted };
  });
  const whole = scores.filter(({ right, of }) => right === of);
  const best = whole.find(({ accepted }) => accepted) ?? whole[0];
  if (best) return best;
  const near = scores.filter(({ accepted }) => accepted);
  return near.toSorted((one, other) => other.right / other.of - one.right / one.of)[0] ?? null;
}
export function shapeOf(part: Part): string {
  if (!part) return "recusada";
  if (!isDrawn(part)) return part.type === "chart" ? `gráfico ${part.form}` : part.type;
  const marks = part.panels.map(({ layers }) => layers.map(({ mark }) => mark).join("+"));
  return `camadas [${marks.join(" | ")}]`;
}
