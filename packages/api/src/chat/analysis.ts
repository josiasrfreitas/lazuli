import { z } from "zod";
import {
  RESULT_BYTES,
  alreadyShown,
  fitEvidence,
  type Evidence,
  type Reading,
} from "./evidence.js";
import type { Writer } from "./tools.js";

const decision = z.object({
  text: z.string(),
  show: z.array(z.enum(["1", "2", "3"])),
  repeat: z.boolean().optional(),
});
const sentences = new Intl.Segmenter("pt-BR", { granularity: "sentence" });
const numbers =
  /(?<currency>R\$\s*)?(?<amount>[−+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?)(?<suffix>\s*(?:%|milhões\b|milhão\b|mil\b))?/giu;
const percent = 100;
const thousand = 1000;
const million = 1_000_000;

function facts(items: Evidence[]): Map<string, Set<number>> {
  const values = new Map<string, Set<number>>();
  for (const item of items) {
    for (const field of item.fields) {
      const group = values.get(field.unit) ?? new Set<number>();
      for (const row of [...item.rows, item.totals]) {
        const value = row[field.name];
        if (typeof value === "number") group.add(value);
      }
      values.set(field.unit, group);
    }
  }
  return values;
}

type Claim = { matches: (value: number) => boolean; currency: boolean; share: boolean };
function derived(group: Set<number>, { matches, share }: Claim): boolean {
  for (const value of group)
    for (const other of group) {
      if (value === other) continue;
      if (
        share
          ? other !== 0 && matches((percent * value) / other)
          : matches(value - other) || matches(value + other)
      )
        return true;
    }
  return false;
}
function supportsGroup([unit, group]: [string, Set<number>], claim: Claim): boolean {
  if (claim.currency && unit !== "money") return false;
  if ((!claim.share || unit === "ratio") && [...group].some((value) => claim.matches(value)))
    return true;
  return derived(group, claim);
}
function supported(match: RegExpExecArray, values: Map<string, Set<number>>): boolean {
  const { amount = "", currency, suffix = "" } = match.groups ?? {};
  let scale = 1;
  if (suffix.includes("mil")) scale = suffix.trim() === "mil" ? thousand : million;
  const target = Number(amount.replaceAll(".", "").replace(",", ".").replace("−", "-"));
  const digits = amount.split(",")[1]?.length ?? 0;
  const matches = (value: number): boolean => Number((value / scale).toFixed(digits)) === target;
  const claim = { matches, currency: Boolean(currency), share: suffix.includes("%") };
  return [...values].some((group) => supportsGroup(group, claim));
}

export function grounded(text: string, items: Evidence[]): string {
  const values = facts(items);
  const dates = items.flatMap(({ today, request, rows }) => [
    today,
    request.period?.from,
    request.period?.to,
    ...rows.flatMap((row) => Object.values(row).filter((value) => typeof value === "string")),
  ]);
  return Array.from(sentences.segment(text), ({ segment }) => {
    const claim = segment.replaceAll(/\b\d{4}(?:-\d{2}){0,2}\b/gu, (date) =>
      dates.some((value) => value?.startsWith(date)) ? "" : date,
    );
    if (
      /\d\.\d{1,2}(?!\d)/u.test(claim) ||
      [...claim.matchAll(numbers)].some((match) => !supported(match, values))
    )
      return "";
    return segment;
  })
    .join("")
    .trim();
}

export function reviewMessage(readings: Reading[]): string {
  return JSON.stringify({
    resultados: readings.map(({ evidence }, index) => ({
      id: String(index + 1),
      ...fitEvidence(evidence, Math.floor(RESULT_BYTES / readings.length)),
    })),
  });
}

function parse(text: string): z.infer<typeof decision> | undefined {
  try {
    return decision.safeParse(JSON.parse(text)).data;
  } catch {
    return text.trim() && !/[{`[]/u.test(text) ? { show: ["1"], text } : undefined;
  }
}

type Review = { writer: Writer; readings: Reading[]; history: Evidence[] };
function selectReadings(
  { readings, history }: Review,
  choice: { show: string[]; repeat: boolean },
): Reading[] {
  const selected: Reading[] = [];
  const previous = [...history];
  for (const [index, reading] of readings.entries()) {
    const { result, evidence, audit } = reading;
    const requested = choice.show.includes(String(index + 1)) || evidence.withheld > 0;
    if (requested && (choice.repeat || !alreadyShown(evidence, previous))) {
      evidence.displayed = true;
      if (result.analysis) {
        if (evidence.withheld > 0) result.analysis.form = "table";
        result.analysis.asOf = evidence.today;
      }
      selected.push(reading);
      previous.push(evidence);
    }
    audit.input.evidence = JSON.stringify(fitEvidence(evidence));
  }
  return selected;
}
export function publishAnalysis(review: Review, raw: string): string {
  const { writer, history, readings } = review;
  const parsed = parse(raw);
  const current = readings.map(({ evidence }) => evidence);
  let text = parsed ? grounded(parsed.text, [...current, ...history]) : "";
  const selected = selectReadings(review, {
    show: text && parsed ? parsed.show : [String(readings.length)],
    repeat: parsed?.repeat ?? false,
  });
  const detail = selected.some(({ evidence }) => evidence.withheld > 0);
  if (!text) text = fallback(selected);
  if (detail && !/tabela/iu.test(text)) text += " Os detalhes estão na tabela.";
  writer.write({ type: "text-start", id: "analysis" });
  writer.write({ type: "text-delta", id: "analysis", delta: text });
  writer.write({ type: "text-end", id: "analysis" });
  for (const reading of selected)
    writer.write({
      type: "data-catalog",
      id: String(readings.indexOf(reading) + 1),
      data: { title: "Análise", result: reading.result },
    });
  return text;
}

function fallback(selected: Reading[]): string {
  return selected.length > 0 ? "Confira os dados abaixo." : "Esse recorte já foi apresentado.";
}
