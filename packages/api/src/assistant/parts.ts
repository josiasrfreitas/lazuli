import type { JsonValue } from "../catalog/definition.js";
import { ASSISTANT_TABLE_COLUMNS } from "@lazuli/validators";
import { EngineError } from "./engine-error.js";
import { Output } from "ai";
import { z } from "zod/v4";
import {
  chartColumns,
  chartProblem,
  legacyForm,
  timeRequired,
  withoutEcho,
  type PieceProblem,
} from "./chart.js";
import { part, storedPart, type Candidate } from "./part-schema.js";
import { chartProjection, tableProjection, PartError, requirePart, numbers } from "./visuals.js";
import type { AnswerPart } from "./answer.js";
import { describePiece, note, type PieceRecord } from "./record.js";
import type { Conversation } from "./session.js";
import { refusalNote, visualName } from "./reasons.js";
import { SourceError } from "./sources/contract.js";
import type { Result, Results } from "./result.js";

export const titleLimit = 160,
  columnLimit = ASSISTANT_TABLE_COLUMNS,
  partLimit = 6;
const envelope = z.strictObject({ parts: z.array(part) });
// Ask for a strict envelope but validate each piece separately to preserve valid siblings.
export const output = Output.object({ schema: envelope });

type Visual = Extract<AnswerPart, { type: "table" | "chart" }>;
export function problem(piece: Visual, result: Result): PieceProblem | undefined {
  const columns = piece.type === "table" ? piece.columns : chartColumns(piece);
  const issue = layoutProblem(piece.title, columns);
  if (issue) return issue;
  const fields = new Map(result.columns.map((column) => [column.name, column.type]));

  const missing = columns.find((name) => !fields.has(name));
  if (missing !== undefined)
    return {
      code: "piece_unknown_column",
      text: `coluna inexistente em ${piece.result}: ${missing}. Colunas disponíveis: ${[...fields.keys()].join(", ")}.`,
    };
  return piece.type === "chart" ? chartProblem(piece, result) : undefined;
}
function layoutProblem(title: string, columns: string[]): PieceProblem | undefined {
  if (!title.trim() || title.length > titleLimit)
    return { code: "piece_title", text: "use um título de 1 a 160 caracteres." };
  if (columns.length === 0 || columns.length > columnLimit)
    return { code: "piece_columns", text: "use de uma a oito colunas." };
  if (new Set(columns).size !== columns.length)
    return { code: "piece_columns", text: "não repita colunas." };
  return undefined;
}
export type Decoded = {
  masked: string;
  answer: (AnswerPart | null)[];
  alternative?: boolean;
  /** The kinds of visual that were refused, when an alternative took their place. */
  refused?: string[];
  recovered?: boolean;
  refusedTotal?: boolean;
  unknown: boolean;
  problems: string[];
  /** What the next turn is told of each visual that did not appear as asked; `""` for the others. */
  notes: string[];
};
export type Reader = { conversation: Pick<Conversation, "deliver" | "result">; results: Results };

/** Told of each piece as soon as it is checked, so that a refusal is kept even if decoding fails. */
export type PieceNote = (piece: Omit<PieceRecord, "attempt">, position: number) => void;
const rawPiece = z.object({ type: z.string().optional(), form: z.string().optional() });
const invalidFormat: PieceProblem = { code: "piece_format", text: "formato inválido." };
const envelopeOf = z.strictObject({ parts: z.array(z.unknown()).max(partLimit) });
export function describe(value: JsonValue | object): Pick<PieceRecord, "type" | "form"> {
  return describePiece(rawPiece.safeParse(value).data ?? {});
}
/** What the log keeps of a piece: as asked, with the code of what kept it from being shown so. */
function recordOf(
  value: JsonValue | object,
  parsed: PieceProblem | AnswerPart,
): Omit<PieceRecord, "attempt"> {
  const described = describe(value);
  if ("code" in parsed) return { ...described, outcome: "refused", code: parsed.code };
  if (parsed.type !== "chart") return { ...described, outcome: "accepted" };
  if (parsed.foldedSeries) return { ...described, outcome: "adapted", code: "chart_many_series" };
  // A chart from before the forms is drawn in one that nobody asked for.
  return { ...described, outcome: described.form === parsed.form ? "accepted" : "adapted" };
}
export async function decode(
  raw: string,
  { conversation, results, stored, tell }: Reader & { stored?: boolean; tell?: PieceNote },
): Promise<Decoded> {
  const parts = envelopeOf.parse(JSON.parse(raw)).parts as JsonValue[];
  // Keep the original aliases for revalidation, but never retry an omitted position.
  const [accepted, answer]: [(Candidate | null)[], (AnswerPart | null)[]] = [[], []];
  const [problems, notes]: [string[], string[]] = [[], []];
  const schema = stored ? storedPart : part;
  let unknown = false;
  const show = async (text: string): Promise<string> => {
    const delivered = await conversation.deliver(text);
    if (delivered.unknown.length > 0) unknown = true;
    return delivered.text;
  };
  for (const value of parts) {
    const piece = schema.safeParse(value).data;
    const parsed = piece ? await validate(piece, { conversation, results, stored }) : invalidFormat;
    note(() => tell?.(recordOf(value, parsed), notes.length));
    notes.push(noteFor(value, parsed));
    if ("code" in parsed) {
      problems.push(`Peça ${answer.length + 1} — ${parsed.text}`);
      accepted.push(null);
      answer.push(null);
      continue;
    }
    accepted.push(piece!);
    answer.push(await reveal(parsed, show));
  }
  if (!unknown && !answer.some((piece) => hasContent(piece)))
    return { ...nothingShown(parts, { problems, stored }), notes };
  return { answer, unknown, problems, notes, masked: JSON.stringify({ parts: accepted }) };
}
const visualKind = z.object({ type: z.enum(["chart", "table", "numbers"]) });
/** What the next turn is told of a piece: its refusal, or the series added up into "Outros". */
function noteFor(value: JsonValue, parsed: PieceProblem | AnswerPart): string {
  if ("code" in parsed) return refusalNote(value, { problem: parsed.text });
  return parsed.type === "chart" && parsed.foldedSeries ? foldedNote(parsed) : "";
}
function foldedNote(chart: Extract<AnswerPart, { type: "chart" }>): string {
  const { shown, total } = chart.foldedSeries!;
  return `Adaptado: ${visualName(chart)} com ${total} séries mostra as ${shown} maiores pelo total e junta o restante em Outros, porque mais de 8 séries não se distinguem.`;
}
/** Every visual was refused: the person is told so. Without even a visual, there was no answer. */
function nothingShown(
  parts: JsonValue[],
  { problems, stored }: { problems: string[]; stored: boolean | undefined },
): Omit<Decoded, "notes"> {
  const refused = visualKinds(parts);
  if (stored || refused.length === 0) throw new EngineError("empty_answer");
  return { ...alternative(problems), refused };
}
function visualKinds(parts: JsonValue[]): string[] {
  return parts.flatMap((value) => visualKind.safeParse(value).data?.type ?? []);
}
function alternative(problems: string[]): Omit<Decoded, "notes"> {
  // Only fixed copy can reach the reader. Validation details may contain internal identifiers.
  const text = problems.some((issue) => issue.endsWith(timeRequired))
    ? timeRequired
    : "Não consigo apresentar esses dados nesse formato. Posso resumir os valores em texto.";
  const parts = [{ type: "text" as const, text }];
  return {
    answer: parts,
    masked: JSON.stringify({ parts }),
    unknown: false,
    alternative: true,
    problems,
  };
}
function hasContent(piece: AnswerPart | null): boolean {
  return piece !== null && (piece.type !== "text" || Boolean(piece.text.trim()));
}

async function reveal(
  piece: AnswerPart,
  show: (text: string) => Promise<string>,
): Promise<AnswerPart> {
  if (piece.type === "text") return { ...piece, text: await show(piece.text) };
  if (piece.type === "numbers") {
    const items = [];
    for (const item of piece.items) {
      const compare = item.compare
        ? { ...item.compare, label: await show(item.compare.label) }
        : null;
      items.push({ ...item, label: await show(item.label), compare });
    }
    return { ...piece, items };
  }
  const title = await show(piece.title);
  if (piece.type === "table" || !piece.style) return { ...piece, title };
  const { subtitle, highlight } = piece.style;
  const labels = [];
  for (const label of highlight) labels.push(await show(label));
  return {
    ...piece,
    title,
    style: { ...piece.style, highlight: labels, subtitle: subtitle ? await show(subtitle) : null },
  };
}

function reader({ conversation, results }: Reader): (id: string) => Promise<Result> {
  const checked = new Map<string, Result>();
  return async (id) => {
    requirePart(/^r[1-9]\d*$/u.test(id), {
      code: "piece_unknown_result",
      text: "use um resultado rN existente.",
    });
    try {
      const result = checked.get(id) ?? (await conversation.result(id));
      checked.set(id, result);
      results.set(id, result);
      return result;
    } catch (error) {
      if (error instanceof SourceError)
        throw new PartError({
          code: "piece_unknown_result",
          text: `resultado ${id} inexistente ou indisponível.`,
        });
      throw error;
    }
  };
}
/** Only what passed is ever stored, so one of these without proof is older than the proof. */
const proven = new Set(["ring", "pie", "stacked", "stacked-100"]);
function vouched(
  loaded: Result,
  { piece, stored }: { piece: Candidate; stored: boolean | undefined },
): Result {
  return stored && "form" in piece && proven.has(piece.form)
    ? { ...loaded, vouched: true }
    : loaded;
}
/** A chart stored before the forms existed takes the one it was drawn with. */
function completed(
  piece: Exclude<Candidate, { type: "text" | "numbers" }>,
  result: Result,
): Visual {
  if (piece.type !== "chart" || "form" in piece) return piece;
  const form = legacyForm(result.rows, piece);
  return { ...piece, form, extra: [], split: null, width: "full", style: null };
}
async function validate(
  piece: Candidate,
  { stored, ...context }: Reader & { stored: boolean | undefined },
): Promise<PieceProblem | AnswerPart> {
  if (piece.type === "text") return piece;
  const kind = { table: "tabela", chart: "gráfico", numbers: "números" }[piece.type];
  const load = reader(context);
  try {
    if (piece.type === "numbers") return await numbers(piece, load);
    const result = vouched(await load(piece.result), { piece, stored });
    const visual = withoutEcho(completed(piece, result));
    const issue = problem(visual, result);
    if (issue) throw new PartError(issue);
    return visual.type === "table"
      ? tableProjection(visual, result)
      : chartProjection(visual, result);
  } catch (error) {
    if (error instanceof PartError) return { ...error.problem, text: kind + ": " + error.message };
    throw error;
  }
}
