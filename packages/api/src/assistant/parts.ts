import { EngineError } from "./engine-error.js";
import { Output } from "ai";
import { z } from "zod/v4";
import {
  chartColumns,
  chartProblem,
  legacyForm,
  timeRequired,
  type PieceProblem,
} from "./chart.js";
import { describePiece, note, type PieceRecord } from "./record.js";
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
function problem(piece: Visual, result: Result): PieceProblem | undefined {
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
  unknown: boolean;
  problems: string[];
};
/** Told of each piece as soon as it is checked, so that a refusal is kept even if decoding fails. */
export type PieceNote = (piece: Omit<PieceRecord, "attempt">) => void;
type Reader = { conversation: Pick<Conversation, "deliver" | "result">; results: Results };
const storedPart = part.or(oldChart);
const rawPiece = z.object({ type: z.string().optional(), form: z.string().optional() });
const invalidFormat: PieceProblem = { code: "piece_format", text: "formato inválido." };
/** Whether the piece reaches the person in a form that nobody asked for. */
function adapted(asked: z.infer<typeof storedPart> | undefined, shown: AnswerPart): boolean {
  return shown.type === "chart" && !(asked && "form" in asked && asked.form === shown.form);
}
const envelopeOf = z.strictObject({ parts: z.array(z.unknown()).max(partLimit) });
type Value = z.infer<typeof envelopeOf>["parts"][number];
type Checking = Reader & { schema: typeof part | typeof storedPart; tell: PieceNote };
/** A piece checked. What the log keeps of it is told at once. */
async function check(
  value: Value,
  { schema, tell, ...reader }: Checking,
): Promise<PieceProblem | AnswerPart> {
  const piece = schema.safeParse(value).data;
  const parsed = piece ? await validate(piece, reader) : invalidFormat;
  const described = describePiece(rawPiece.safeParse(value).data ?? {});
  tell(
    "code" in parsed
      ? { ...described, outcome: "refused", code: parsed.code }
      : { ...described, outcome: adapted(piece, parsed) ? "adapted" : "accepted" },
  );
  return parsed;
}
export async function decode(
  raw: string,
  { conversation, results, stored, tell }: Reader & { stored?: boolean; tell?: PieceNote },
): Promise<Decoded> {
  const { parts } = envelopeOf.parse(JSON.parse(raw));
  // Keep the original aliases for revalidation, but never retry an omitted position.
  const accepted: (AnswerPart | null)[] = [];
  const answer: (AnswerPart | null)[] = [];
  const problems: string[] = [];
  const schema = stored ? storedPart : part;
  let unknown = false;
  for (const value of parts) {
    const parsed = await check(value, {
      schema,
      conversation,
      results,
      tell: (piece) => note(() => tell?.(piece)),
    });
    if ("code" in parsed) {
      problems.push(`Peça ${answer.length + 1} — ${parsed.text}`);
      accepted.push(null);
      answer.push(null);
      continue;
    }

    accepted.push(parsed);
    const delivered = await reveal(parsed, conversation);
    unknown ||= delivered.unknown;
    answer.push(delivered.piece);
  }
  if (!unknown && !answer.some((piece) => hasContent(piece)))
    return alternative(problems, !stored && hasVisual(parts));
  return { answer, unknown, problems, masked: JSON.stringify({ parts: accepted }) };
}
async function reveal(
  piece: AnswerPart,
  conversation: Reader["conversation"],
): Promise<{ piece: AnswerPart; unknown: boolean }> {
  const { text, unknown } = await conversation.deliver(
    piece.type === "text" ? piece.text : piece.title,
  );
  return {
    piece: piece.type === "text" ? { ...piece, text } : { ...piece, title: text },
    unknown: unknown.length > 0,
  };
}
const visualKind = z.object({ type: z.enum(["chart", "table"]) });
function hasVisual(parts: Parameters<typeof visualKind.safeParse>[0][]): boolean {
  return parts.some((value) => visualKind.safeParse(value).success);
}
function alternative(problems: string[], refused: boolean): Decoded {
  // Without a refused visual there is nothing to explain.
  if (!refused) throw new EngineError("empty_answer");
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

async function validate(
  piece: z.infer<typeof storedPart>,
  { conversation, results }: Reader,
): Promise<PieceProblem | AnswerPart> {
  if (piece.type === "text") return piece;
  const kind = piece.type === "table" ? "tabela" : "gráfico";
  if (!/^r[1-9]\d*$/u.test(piece.result))
    return { code: "piece_unknown_result", text: kind + ": use um resultado rN existente." };
  try {
    const result = await conversation.result(piece.result);
    results.set(piece.result, result);
    const visual =
      piece.type === "chart" && !("form" in piece)
        ? { ...piece, form: legacyForm(result.rows, piece), extra: [], split: null }
        : piece;
    const issue = problem(visual, result);
    return issue ? { ...issue, text: kind + ": " + issue.text } : visual;
  } catch (error) {
    if (error instanceof SourceError)
      return {
        code: "piece_unknown_result",
        text: `${kind}: resultado ${piece.result} inexistente ou indisponível.`,
      };
    throw error;
  }
}
