import type { Cell, Result, Row } from "../../src/assistant/result.js";
import { requirePart } from "../../src/assistant/visuals.js";
import { wordOf, type Context } from "./layers-draft.js";
import { measureOf } from "./layers-units.js";
import type { Phrase, Shown } from "./view-drawn.js";

/* A binding names a value; here it becomes one, or a reason the model can act on. */

/** The row a repeated piece is at, and the result it belongs to. */
export type At = { id: string; result: Result; row: Row } | null;
export type Bound = { shown: Shown; result: Result; column: string };

const HOLE = /\{\{\s*([^{}]+?)\s*\}\}/gu;
const textLimit = 400;

export async function loaded(id: string, context: Context): Promise<Result> {
  requirePart(/^r[1-9]\d*$/u.test(id), `${id} não é um resultado rN.`);
  const result = await context.load(id);
  requirePart(!result.cut && result.total === result.rows.length, "use um resultado completo.");
  return result;
}
export function requireColumn(
  { id, result }: { id: string; result: Result },
  column: string,
): Result["columns"][number] {
  const found = result.columns.find(({ name }) => name === column);
  requirePart(
    found !== undefined,
    `coluna inexistente em ${id}: ${column}. Disponíveis: ${result.columns.map(({ name }) => name).join(", ")}.`,
  );
  return found;
}

export function showCell(
  { value, column, result }: { value: Cell | undefined; column: string; result: Result },
  context: Context,
): Shown {
  const known = result.columns.find(({ name }) => name === column);
  if (value === null || value === undefined) return { value: null, kind: "text" };
  if (typeof value === "boolean" || known?.type === "boolean")
    return { value: Boolean(value), kind: "yesno" };
  if (typeof value === "number") {
    const { kind, factor } = measureOf(result, column);
    return { value: value * factor, kind };
  }
  if (known?.type === "date" || known?.unit === "month" || column === "mes")
    return { value, kind: "date" };
  return { value: wordOf({ value, column, result }, context), kind: "text" };
}

/** `r4.saldo_reais`, or `.saldo_reais` at the row of a `repeat`. */
export async function bind(
  path: string,
  { at, context }: { at: At; context: Context },
): Promise<Bound> {
  const dot = path.indexOf(".");
  requirePart(dot >= 0, `${path} não é uma ligação. Use r4.coluna ou, dentro de repeat, .coluna.`);
  const id = path.slice(0, dot);
  const column = path.slice(dot + 1);
  if (id === "" || id === at?.id) {
    requirePart(at !== null, `.${column} só vale dentro de repeat.`);
    requireColumn(at, column);
    const { result, row } = at;
    return { result, column, shown: showCell({ value: row[column], column, result }, context) };
  }
  const result = await loaded(id, context);
  requireColumn({ id, result }, column);
  requirePart(
    result.rows.length === 1,
    `${id} tem ${String(result.rows.length)} linhas. Calcule uma linha só ou use repeat.`,
  );
  const value = result.rows[0]?.[column];
  return { result, column, shown: showCell({ value, column, result }, context) };
}

/** A figure of data typed by hand. What the person wrote may be said back. */
function typedFigure(words: string, said: readonly string[]): string | undefined {
  const known = new Set(said.flatMap((message) => message.match(/\d+/gu) ?? []));
  return (words.match(/\d+/gu) ?? []).find((figure) => !known.has(figure));
}

export async function phrase(text: string, place: { at: At; context: Context }): Promise<Phrase> {
  requirePart(text.trim() !== "" && text.length <= textLimit, "use textos de 1 a 400 caracteres.");
  const { context } = place;
  const figure = typedFigure(text.replaceAll(HOLE, " "), context.messages);
  requirePart(
    figure === undefined,
    `${figure ?? ""} foi digitado. Use uma ligação como {{r4.coluna}}.`,
  );
  const parts: Phrase = [];
  let end = 0;
  for (const match of text.matchAll(HOLE)) {
    if (match.index > end) parts.push(context.reveal(text.slice(end, match.index)));
    parts.push((await bind(match[1] ?? "", place)).shown);
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push(context.reveal(text.slice(end)));
  return parts;
}
