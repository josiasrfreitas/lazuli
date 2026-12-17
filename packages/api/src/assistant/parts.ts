import { jsonSchema, Output } from "ai";
import { z } from "zod/v4";
import type { AnswerPart } from "./answer.js";
import type { Conversation } from "./tools.js";
import type { Results } from "./result.js";

const field = z.string();
const data = { result: field, title: field };
const part = z.union([
  z.strictObject({ type: z.literal("text"), text: field }),
  z.strictObject({ type: z.literal("chart"), ...data, x: field, y: field }),
  z.strictObject({ type: z.literal("table"), ...data, columns: z.array(field) }),
]);
const envelope = z.strictObject({ parts: z.array(part) });
const schema = z.toJSONSchema(envelope, { target: "draft-7" });
// Ask for a strict envelope but validate each piece separately to preserve valid siblings.
export const output = Output.object({ schema: jsonSchema<{ parts: unknown[] }>(schema) });

function valid(part: Exclude<AnswerPart, { type: "text" }>, results: Results): boolean {
  const result = results.get(part.result);
  if (!result || !part.title.trim() || part.title.length > 160) return false;
  const fields = new Map(result.columns.map((column) => [column.name, column]));
  if (part.type === "table")
    return (
      part.columns.length > 0 &&
      part.columns.length <= 8 &&
      new Set(part.columns).size === part.columns.length &&
      part.columns.every((name) => fields.has(name))
    );
  return (
    part.x !== part.y &&
    fields.has(part.x) &&
    fields.get(part.y)?.type === "number" &&
    result.rows.length > 0
  );
}
export async function decode(raw: string, conversation: Conversation, results: Results) {
  const { parts } = z.strictObject({ parts: z.array(z.unknown()).max(6) }).parse(JSON.parse(raw));
  const answer: (AnswerPart | null)[] = [];
  let unknown = false;
  for (const value of parts) {
    const parsed = part.safeParse(value).data;
    if (!parsed || (parsed.type !== "text" && !valid(parsed, results))) {
      answer.push(null);
      continue;
    }
    if (parsed.type !== "text") await conversation.result(parsed.result);
    const delivered = await conversation.deliver(
      parsed.type === "text" ? parsed.text : parsed.title,
    );
    if (delivered.unknown.length) unknown = true;
    answer.push(
      parsed.type === "text"
        ? { ...parsed, text: delivered.text }
        : { ...parsed, title: delivered.text },
    );
  }
  if (!answer.some((piece) => piece?.type === "text" && piece.text.trim()))
    throw new Error("Missing text");
  return { answer, unknown };
}
