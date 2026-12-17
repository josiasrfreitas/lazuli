import { Output } from "ai";
import { z } from "zod/v4";
import type { AnswerPart } from "./answer.js";
import type { Conversation } from "./session.js";
import { SourceError } from "./sources/contract.js";
import type { Results } from "./result.js";

const titleLimit = 160,
  columnLimit = 8,
  partLimit = 6;
const field = z.string();
const data = { result: field, title: field };
const part = z.union([
  z.strictObject({ type: z.literal("text"), text: field }),
  z.strictObject({ type: z.literal("chart"), ...data, ["x"]: field, ["y"]: field }),
  z.strictObject({ type: z.literal("table"), ...data, columns: z.array(field) }),
]);
const envelope = z.strictObject({ parts: z.array(part) });
// Ask for a strict envelope but validate each piece separately to preserve valid siblings.
export const output = Output.object({ schema: envelope });

function valid(part: Exclude<AnswerPart, { type: "text" }>, results: Results): boolean {
  const result = results.get(part.result);
  if (!result || !part.title.trim() || part.title.length > titleLimit) return false;
  const fields = new Map(result.columns.map((column) => [column.name, column]));
  if (part.type === "table") return validColumns(part.columns, fields);
  return (
    part.x !== part.y &&
    fields.has(part.x) &&
    fields.get(part.y)?.type === "number" &&
    result.rows.length > 0
  );
}
function validColumns(columns: string[], fields: ReadonlyMap<string, object>): boolean {
  return (
    columns.length > 0 &&
    columns.length <= columnLimit &&
    new Set(columns).size === columns.length &&
    columns.every((name) => fields.has(name))
  );
}
export type Decoded = { masked: string; answer: (AnswerPart | null)[]; unknown: boolean };
export async function decode(
  raw: string,
  { conversation, results }: { conversation: Conversation; results: Results },
): Promise<Decoded> {
  const { parts } = z
    .strictObject({ parts: z.array(z.unknown()).max(partLimit) })
    .parse(JSON.parse(raw));
  // Keep the original aliases for revalidation, but never retry an omitted position.
  const accepted: (AnswerPart | null)[] = [];
  const answer: (AnswerPart | null)[] = [];
  let unknown = false;
  for (const value of parts) {
    const parsed = part.safeParse(value).data;
    if (!parsed || !(await allowed(parsed, { conversation, results }))) {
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
  if (!unknown && !answer.some((piece) => hasText(piece))) throw new Error("Missing text");
  return { answer, unknown, masked: JSON.stringify({ parts: accepted }) };
}
function hasText(piece: AnswerPart | null): boolean {
  return piece?.type === "text" && Boolean(piece.text.trim());
}

async function allowed(
  piece: AnswerPart,
  { conversation, results }: { conversation: Conversation; results: Results },
): Promise<boolean> {
  if (piece.type === "text") return true;
  if (!/^r[1-9]\d*$/u.test(piece.result)) return false;
  try {
    results.set(piece.result, await conversation.result(piece.result));
  } catch (error) {
    if (error instanceof SourceError) return false;
    throw error;
  }
  return valid(piece, results);
}
