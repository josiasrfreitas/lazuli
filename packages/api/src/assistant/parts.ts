import { EngineError } from "./engine-error.js";
import { Output } from "ai";
import { z } from "zod/v4";
import { chartColumns, chartProblem, legacyForm } from "./chart.js";
import { chartForms, type AnswerPart } from "./answer.js";
import type { Conversation } from "./session.js";
import { SourceError } from "./sources/contract.js";
import type { Result, Results } from "./result.js";

const titleLimit = 160,
  columnLimit = 8,
  partLimit = 6;
const field = z.string();
const data = { result: field, title: field };
const oldChart = z.strictObject({ type: z.literal("chart"), ...data, ["x"]: field, ["y"]: field });
const part = z.union([
  z.strictObject({ type: z.literal("text"), text: field }),
  oldChart.extend({ form: z.enum(chartForms), extra: z.array(field), split: field.nullable() }),
  z.strictObject({ type: z.literal("table"), ...data, columns: z.array(field) }),
]);
const envelope = z.strictObject({ parts: z.array(part) });
// Ask for a strict envelope but validate each piece separately to preserve valid siblings.
export const output = Output.object({ schema: envelope });

type Visual = Exclude<AnswerPart, { type: "text" }>;
function problem(piece: Visual, result: Result): string | undefined {
  const columns = piece.type === "table" ? piece.columns : chartColumns(piece);
  const issue = layoutProblem(piece.title, columns);
  if (issue) return issue;
  const fields = new Map(result.columns.map((column) => [column.name, column.type]));

  const missing = columns.find((name) => !fields.has(name));
  if (missing !== undefined)
    return `coluna inexistente em ${piece.result}: ${missing}. Colunas disponíveis: ${[...fields.keys()].join(", ")}.`;
  return piece.type === "chart" ? chartProblem(piece, result) : undefined;
}
function layoutProblem(title: string, columns: string[]): string | undefined {
  if (!title.trim() || title.length > titleLimit) return "use um título de 1 a 160 caracteres.";
  if (columns.length === 0 || columns.length > columnLimit) return "use de uma a oito colunas.";
  if (new Set(columns).size !== columns.length) return "não repita colunas.";
  return undefined;
}
export type Decoded = {
  masked: string;
  answer: (AnswerPart | null)[];
  unknown: boolean;
  problems: string[];
};
type Reader = { conversation: Pick<Conversation, "deliver" | "result">; results: Results };
const storedPart = part.or(oldChart);
export async function decode(
  raw: string,
  { conversation, results, stored }: Reader & { stored?: boolean },
): Promise<Decoded> {
  const { parts } = z
    .strictObject({ parts: z.array(z.unknown()).max(partLimit) })
    .parse(JSON.parse(raw));
  // Keep the original aliases for revalidation, but never retry an omitted position.
  const accepted: (AnswerPart | null)[] = [];
  const answer: (AnswerPart | null)[] = [];
  const problems: string[] = [];
  const schema = stored ? storedPart : part;
  let unknown = false;
  for (const value of parts) {
    const piece = schema.safeParse(value).data;
    const parsed = piece ? await validate(piece, { conversation, results }) : "formato inválido.";
    if (typeof parsed === "string") {
      problems.push(`Peça ${answer.length + 1} — ${parsed}`);
      accepted.push(null);
      answer.push(null);
      continue;
    }

    accepted.push(parsed);
    const delivered = await conversation.deliver(
      parsed.type === "text" ? parsed.text : parsed.title,
    );
    if (delivered.unknown.length > 0) unknown = true;
    answer.push(
      parsed.type === "text"
        ? { ...parsed, text: delivered.text }
        : { ...parsed, title: delivered.text },
    );
  }
  if (!unknown && !answer.some((piece) => hasContent(piece))) throw new EngineError("empty_answer");
  return { answer, unknown, problems, masked: JSON.stringify({ parts: accepted }) };
}
function hasContent(piece: AnswerPart | null): boolean {
  return piece !== null && (piece.type !== "text" || Boolean(piece.text.trim()));
}

async function validate(
  piece: z.infer<typeof storedPart>,
  { conversation, results }: Reader,
): Promise<string | AnswerPart> {
  if (piece.type === "text") return piece;
  const kind = piece.type === "table" ? "tabela" : "gráfico";
  if (!/^r[1-9]\d*$/u.test(piece.result)) return kind + ": use um resultado rN existente.";
  try {
    const result = await conversation.result(piece.result);
    results.set(piece.result, result);
    const visual =
      piece.type === "chart" && !("form" in piece)
        ? { ...piece, form: legacyForm(result.rows, piece), extra: [], split: null }
        : piece;
    const issue = problem(visual, result);
    return issue ? kind + ": " + issue : visual;
  } catch (error) {
    if (error instanceof SourceError)
      return `${kind}: resultado ${piece.result} inexistente ou indisponível.`;
    throw error;
  }
}
