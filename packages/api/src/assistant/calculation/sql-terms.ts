import { maskLiterals, selects, surface } from "./sql-text.js";

/*
 * What each column of a SELECT is, read from its whole expression and from nothing less. A part that
 * looks like a sum inside a longer expression says nothing of the column, so it is never searched
 * for: an expression is one of the shapes below from its first letter to its last, or it is unknown.
 */

type Named = { name: string; qualifier: string | undefined };
export type Shape =
  | ({ kind: "column" } & Named)
  | ({ kind: "aggregate"; call: string; distinct: boolean } & Named)
  | { kind: "unknown" };
/** Without a name when the query gives none: it still holds its place among the others. */
export type Term = { name: string | undefined; shape: Shape };
export type Statement = { terms: Term[]; star: boolean; distinct: boolean; relation: string };

const column = String.raw`(?:(\w+)\.)?([a-z_]\w*)`;
const direct = new RegExp(`^${column}$`, "u");
const aggregate = new RegExp(
  String.raw`^(sum|count|avg|min|max)\((distinct )?(?:\*|${column})\)$`,
  "u",
);

/** The same expression without parentheses around a name, or around a whole call. */
function bare(expression: string): string {
  const tight = expression
    .trim()
    .replaceAll(/\s+/gu, " ")
    .replaceAll(/ ?([().]) ?/gu, "$1");
  const inner = tight
    .replaceAll(/(?<![\w)])\(([\w.]+|\w+\([^()]*\))\)/gu, "$1")
    .replaceAll(/(?<=\b(?:sum|count|avg|min|max)\()\(([\w.]+)\)(?=\))/gu, "$1");
  return inner === tight ? tight : bare(inner);
}

function shapeOf(expression: string): Shape {
  const text = bare(expression);
  const plain = direct.exec(text);
  if (plain) return { kind: "column", qualifier: plain[1], name: plain[2]! };
  const found = aggregate.exec(text);
  if (!found) return { kind: "unknown" };
  const [, call, distinct, qualifier, name = "*"] = found;
  return { kind: "aggregate", call: call!, distinct: distinct !== undefined, qualifier, name };
}

/** Splits at the commas outside every parenthesis. */
function listed(list: string): string[] {
  let start = 0;
  return surface(list)
    .split(",")
    .map((part) => {
      const term = list.slice(start, start + part.length).trim();
      start += part.length + 1;
      return term;
    });
}

/** The name a term gives its column: after AS, after the expression, or the column's own. */
function termOf(text: string): Term {
  const aliased = /^(.+?)(?:\s+as\s+|(?<=\))\s*|\s+)(\w+)$/su.exec(text);
  if (aliased) return { name: aliased[2]!, shape: shapeOf(aliased[1]!) };
  const shape = shapeOf(text);
  return { name: shape.kind === "column" ? shape.name : undefined, shape };
}

function statementOf(text: string): Statement | undefined {
  const flat = surface(text);
  const from = flat.search(/\bselect\b/u);
  const to = flat.search(/\bfrom\b/u);
  if (from < 0 || to < from) return;
  const opening = /^select\s+(distinct\s+)?/u.exec(text.slice(from, to));
  if (!opening) return;
  const parts = listed(text.slice(from + opening[0].length, to));
  const ending = flat.slice(to).search(/\b(?:where|group\s+by|having|order\s+by|limit)\b/u);
  return {
    terms: parts.map((part) => termOf(part)),
    star: parts.some((part) => /^(?:\w+\.)?\*$/u.test(part)),
    distinct: opening[1] !== undefined,
    relation: text.slice(to, ending < 0 ? undefined : to + ending),
  };
}

function normalized(sql: string): string {
  return maskLiterals(sql).replaceAll('"', "").toLowerCase();
}

/** The only SELECT of a query that reads the given results directly, with nothing in between. */
export function plainStatement(sql: string): Statement | undefined {
  const text = normalized(sql);
  if (/\b(?:union|except|intersect)\b|^\s*with\b/u.test(text)) return;
  const statement = statementOf(text);
  return statement && !/\bselect\b/u.test(statement.relation) ? statement : undefined;
}

/** The SELECTs that a set operation puts one under the other, or the only one. */
function arms(text: string): (Statement | undefined)[] {
  let start = 0;
  return surface(text)
    .split(/(\b(?:union(?:\s+all)?|except|intersect)\b)/u)
    .flatMap((piece, index) => {
      const arm = text.slice(start, start + piece.length);
      start += piece.length;
      return index % 2 === 0 ? [statementOf(arm)] : [];
    });
}

/** Every query inside this one, what it reads before what reads it, and each with its arms. */
export function queries(sql: string): Statement[][] {
  const text = normalized(sql);
  // A recursive query feeds itself, and a list of names beside WITH renames what comes inside.
  if (/\brecursive\b|\w\s*\([\w\s,]+\)\s*as\s*\(/u.test(text)) return [];
  const [outer, ...inside] = selects(text);
  return [...inside, outer!].map((query) => {
    const read = arms(query);
    // One part that cannot be read leaves the whole without proof.
    return read.every((arm) => arm !== undefined) ? read : [];
  });
}
