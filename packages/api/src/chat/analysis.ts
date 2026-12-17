import { headline, scopeLine } from "./caption.js";
import { offersFor, definition, selectedOffer } from "./continuation.js";
import { cutLabel } from "./quantities.js";
import type { StaffUser } from "../trpc/context.js";
import { checkSentences, sourceMap } from "./claims.js";
import type { Block } from "../agent-data/index.js";
import { z } from "zod";
import { alreadyShown, type Evidence, type Reading } from "./evidence.js";
import type { Writer } from "./tools.js";

const decision = z.object({
  text: z.string(),
  show: z.array(z.enum(["1", "2", "3"])),
  headlines: z.record(z.string(), z.string()).optional(),
  emphasis: z.record(z.string(), z.array(z.string())).optional(),
  repeat: z.boolean().optional(),
  note: z.string().optional(),
  offer: z.string().optional(),
  forms: z
    .record(
      z.string(),
      z.enum([
        "table",
        "number",
        "bars",
        "line",
        "pivot",
        "scatter",
        "grouped",
        "stacked",
        "multiples",
        "histogram",
        "funnel",
        "cohort",
      ]),
    )
    .optional(),
});
export type ClaimCheck = {
  sourced?: boolean;
  question: string;
  totals: { droppedSentences: number };
};
export function publication(
  text: string,
  review: Pick<Review, "writer" | "history" | "readings" | "check">,
): string {
  const checked = checkSentences(text, {
    question: review.check?.question ?? "",
    sources: sourceMap(
      review.readings.map((item) => item.evidence),
      review.history,
    ),
  });
  if (review.check) review.check.totals.droppedSentences += checked.dropped;
  if (checked.sources.length > 0) {
    if (review.check) review.check.sourced = true;
    review.writer.write({
      type: "data-sources",
      data: { text: checked.text, sources: checked.sources },
    });
  }
  return checked.text;
}
export function needsRepair(raw: string, review: Review): boolean {
  let texts = [raw];
  try {
    const body = JSON.parse(raw) as { text?: string; blocks?: { text?: string }[] };
    texts = body.text ? [body.text] : (body.blocks ?? []).map((block) => block.text ?? "");
  } catch {
    if (raw.startsWith("{") && !raw.startsWith("{{")) return false;
  }
  const sources = sourceMap(
    review.readings.map((item) => item.evidence),
    review.history,
  );
  return texts.some(
    (text) =>
      typeof text === "string" &&
      checkSentences(text, { question: review.check?.question ?? "", sources }).dropped > 0,
  );
}
export function reviewMessage(readings: Reading[], access: StaffUser): string {
  const latest = readings.at(-1)!;
  latest.offers = latest.evidence.operation ? [] : offersFor(latest.evidence, access);
  return JSON.stringify({
    offers: latest.offers.map(({ key, question }) => ({ key, question })),
    notes: latest.result.analysis?.measures.map((field) => field.name),
    resultados: readings.map(({ evidence }, index) => ({
      id: String(index + 1),
      rowCount: evidence.rows.length + evidence.omitted + evidence.withheld,
      ...evidence,
    })),
  });
}

function parse(text: string): z.infer<typeof decision> | undefined {
  try {
    return decision.safeParse(JSON.parse(text)).data;
  } catch {
    return text.trim() && (text.startsWith("{{") || !/[{`[]/u.test(text))
      ? { show: ["1"], text }
      : undefined;
  }
}

type Review = { check?: ClaimCheck; writer: Writer; readings: Reading[]; history: Evidence[] };
function selectReadings(
  { readings, history }: Review,
  choice: { show: string[]; repeat: boolean; forms: Record<string, string> | undefined },
): Reading[] {
  const selected: Reading[] = [];
  const previous = [...history];
  const order = [...new Set(choice.show)];
  const replaced = new Set(
    readings.flatMap((reading) => (reading.trace ? [reading.trace.operation.source] : [])),
  );
  for (const [index, reading] of readings.entries()) {
    const { evidence } = reading;
    const requested =
      order.includes(String(index + 1)) ||
      (evidence.withheld > 0 && !replaced.has(String(index + 1)));
    if (requested && (choice.repeat || !alreadyShown(evidence, previous))) {
      evidence.displayed = true;
      chooseForm(reading, choice.forms?.[String(index + 1)]);
      selected.push(reading);
      previous.push(evidence);
    }
  }
  const position = (reading: Reading): number =>
    order.indexOf(String(readings.indexOf(reading) + 1));
  return selected.toSorted((left, right) => position(left) - position(right));
}
export function publishAnalysis(review: Review, raw: string): string {
  const { writer, readings } = review;
  if (readings.every((reading) => emptyRead(reading))) {
    const reason =
      "Não encontrei registros nesse recorte. " +
      readings.map((item) => cutLabel(item.evidence)).join(" / ") +
      ".";
    sendText(writer, reason);
    return reason;
  }
  const parsed = parse(raw);
  let text = parsed ? publication(factualPart(parsed.text), review) : "";
  const selected = selectReadings(review, {
    show: parsed?.show ?? [String(readings.length)],
    repeat: parsed?.repeat ?? false,
    forms: parsed?.forms,
  });
  const detail = selected.some(({ evidence }) => evidence.withheld > 0);
  if (!text) text = fallback(selected);
  text = withLimits(text, { readings, detail });
  const latest = readings.at(-1);
  text = [text, definition(latest, parsed?.note), selectedOffer(latest, parsed?.offer)]
    .filter(Boolean)
    .join("\n");
  sendText(writer, text);
  publishSelected(review, { selected, choice: parsed });
  return text;
}
function emptyRead({ result, evidence }: Reading): boolean {
  return result.rows.length === 0 && !evidence.coverage && !evidence.excludedStudents;
}
function sendText(writer: Writer, text: string): void {
  writer.write({ type: "text-start", id: "analysis" });
  writer.write({ type: "text-delta", id: "analysis", delta: text });
  writer.write({ type: "text-end", id: "analysis" });
}

function fallback(selected: Reading[]): string {
  return selected.length > 0 ? "Confira os dados abaixo." : "Esse recorte já foi apresentado.";
}

function chooseForm({ result, evidence }: Reading, form?: string): void {
  const selected = evidence.withheld > 0 ? "table" : form;
  if (selected) evidence.request.form = selected;
  if (!result.analysis) return;
  if (selected) result.analysis.form = selected;
  result.analysis.asOf = evidence.today;
}

function chartForm(form?: string): boolean {
  return form === "bars" || form === "line";
}
function fixedBlock({ result, evidence }: Reading, id: string): Block {
  const { form } = evidence.request;
  const [field] = evidence.fields;
  const [axis] = evidence.axes;
  if (form === "number" && field && result.rows.length === 1 && evidence.fields.length === 1)
    return { type: "stat", column: field.name, result: id, label: field.label, aggregate: "first" };
  if (
    chartForm(form) &&
    axis &&
    field &&
    evidence.axes.length === 1 &&
    evidence.fields.every((metric) => metric.unit === field.unit)
  )
    return {
      type: "chart",
      result: id,
      // oxlint-disable-next-line eslint-compat/id-length -- Chart schema
      x: axis.name,
      series: evidence.fields.map((metric) => ({
        column: metric.name,
        mark: form === "bars" ? "bar" : "line",
      })),
    };
  return { type: "table", result: id, columns: result.columns.map((column) => column.name) };
}
function presentation(
  reading: Reading,
  { choice, id }: { choice: z.infer<typeof decision> | undefined; id: string },
): { title: string; emphasis: string[] } {
  return {
    title: headline(choice?.headlines?.[id], reading.evidence) ?? reading.fixed?.title ?? "Análise",
    emphasis:
      choice?.emphasis?.[id]?.filter((name) =>
        reading.evidence.fields.some((field) => field.name === name),
      ) ?? [],
  };
}
function publishSelected(
  { writer, readings }: Review,
  { selected, choice }: { selected: Reading[]; choice: z.infer<typeof decision> | undefined },
): void {
  const blocks: Block[] = [];
  for (const reading of selected) {
    const id = String(readings.indexOf(reading) + 1);
    const { fixed, result } = reading;
    writer.write({
      type: "data-catalog",
      id,
      data: {
        ...presentation(reading, { choice, id }),
        scope: scopeLine(reading),
        ...(reading.trace ? { trace: reading.trace } : {}),
        result,
        ...(fixed ? { input: fixed.input } : {}),
      },
    });
    if (fixed) blocks.push(fixedBlock(reading, id));
  }
  if (blocks.length > 0) writer.write({ type: "data-blocks", data: { blocks } });
}

function withLimits(
  text: string,
  { readings, detail }: { readings: Reading[]; detail: boolean },
): string {
  if (readings.some((item) => item.evidence.coverage))
    text += " A cobertura é parcial. Há grupos indisponíveis ou fora do recorte.";
  if (readings.some((item) => item.evidence.excludedStudents))
    text += " Há alunos fora da contagem por falta de estágio.";
  if (detail && !/tabela/iu.test(text)) text += " Os detalhes estão na tabela.";
  return text;
}

// Offers after a read must name a server-validated continuation, never an arbitrary question.
function factualPart(text: string): string {
  const segments = new Intl.Segmenter("pt-BR", { granularity: "sentence" });
  return [...segments.segment(text)]
    .map(({ segment }) => segment)
    .filter((segment) => !segment.trimEnd().endsWith("?"))
    .join("")
    .replaceAll("{{abertura:limite}}", "")
    .trim();
}
