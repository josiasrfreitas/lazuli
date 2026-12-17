import type { SqlRequest } from "./contract.js";
import type { Result, Row } from "../result.js";
import { maskLiterals, selects, surface } from "./sql-text.js";

/*
 * Which columns of a SELECT are proven sums or plain counts of rows. Anything not recognized here
 * has no proof, whatever its name says.
 */

type Output = { names: string[]; rows: Row[]; grand: Row | undefined };
/** `from` and `to` bound the outer list, whose own names say nothing about what it reads. */
type Query = { text: string; tables: Result[]; from: number; to: number };
type Term = { expression: string; query: Query; seen: ReadonlySet<number> };

const aggregates = /\b(?:count|sum|avg|min|max|total)\s*\(/u;

/** What is between the parentheses, when the call is the whole expression. */
function argument(expression: string, call: RegExp): string | undefined {
  const name = call.exec(expression)?.[0];
  if (!name || !expression.endsWith(")")) return;
  const inner = expression.slice(name.length, -1);
  let depth = 0;
  for (const token of inner.match(/[()]/gu) ?? []) {
    depth += token === "(" ? 1 : -1;
    if (depth < 0) return;
  }
  return depth === 0 ? inner.trim() : undefined;
}

/** Rounding to cents and a zero for nothing keep a sum a sum. */
function unwrapped(expression: string): string {
  const rounded = argument(expression, /^round\s*\(/u);
  const filled = argument(expression, /^(?:coalesce|ifnull)\s*\(/u);
  const inner =
    /^(.+),\s*[2-9]$/su.exec(rounded ?? "") ?? /^(.+),\s*0(?:\.0+)?$/su.exec(filled ?? "");
  return inner ? unwrapped(inner[1]!.trim()) : expression;
}

/** The expression that ends here, back to the comma or the SELECT that opens it. */
function expressionBefore(text: string, end: number): string {
  let depth = 0;
  let start = end;
  while (start > 0) {
    const token = text[start - 1]!;
    if (token === ")") depth++;
    if (token === "(" && depth-- === 0) break;
    if (depth === 0 && (token === "," || /^select\b/u.test(text.slice(start)))) break;
    start--;
  }
  return text
    .slice(start, end)
    .replace(/^\s*select\s+(?:distinct\s+)?/u, "")
    .trim();
}

type Definition = { at: number; expression: string };
/** Every inner expression given this name, with AS or right after a closing parenthesis or END. */
function definitions(name: string, { text, from, to }: Query): Definition[] {
  const named = new RegExp(String.raw`\bas\s+${name}\b|(?<=\)|\bend)\s+${name}\b`, "gu");
  return [...text.matchAll(named)]
    .filter(({ index }) => index < from || index >= to)
    .map(({ index }) => ({ at: index, expression: expressionBefore(text, index) }));
}

function columnAdds(reference: string, { query, seen }: Omit<Term, "expression">): boolean {
  const [name, qualifier] = reference.split(".").toReversed();
  const inner = definitions(name!, query).filter(({ at }) => !seen.has(at));
  if (inner.length > 0) {
    const known = new Set([...seen, ...inner.map(({ at }) => at)]);
    return inner.every(({ expression }) => adds({ expression, query, seen: known }));
  }
  const tables = query.tables.filter(
    (table) =>
      (table.name === qualifier || !query.tables.some((other) => other.name === qualifier)) &&
      table.columns.some((column) => column.name.toLowerCase() === name),
  );
  return (
    tables.length > 0 &&
    tables.every((table) => table.additive?.some((one) => one.toLowerCase() === name))
  );
}

/** One condition that keeps or drops each value: a sum over part of the rows. */
const conditional =
  /^case\s+when\b(?:(?!\b(?:when|case|then|else)\b).)+\bthen\s+([\w.]+)(?:\s+else\s+([\w.]+))?\s+end$/su;

function adds(term: Term): boolean {
  const expression = unwrapped(term.expression.trim());
  const filtered = /^(.+\))\s*filter\s*\(.+\)$/su.exec(expression);
  if (filtered) return adds({ ...term, expression: filtered[1]! });
  const counted = argument(expression, /^count\s*\(/u);
  if (counted !== undefined) return !/^distinct\b/u.test(counted);
  const summed = argument(expression, /^sum\s*\(/u);
  if (summed !== undefined)
    return (
      !/^distinct\b/u.test(summed) && (summed === "1" || adds({ ...term, expression: summed }))
    );
  const kept = conditional.exec(expression);
  if (kept)
    return kept
      .slice(1)
      .every(
        (value) =>
          value === undefined ||
          /^(?:0|1|null)$/u.test(value) ||
          adds({ ...term, expression: value }),
      );
  return /^(?:\w+\.)?[a-z_]\w*$/u.test(expression) && columnAdds(expression, term);
}

/** A person counted in two groups makes the groups add up to more than everyone. */
function disjoint(name: string, { rows, grand }: Output): boolean {
  const whole = grand?.[name];
  return (
    typeof whole === "number" && rows.reduce((sum, row) => sum + Number(row[name]), 0) === whole
  );
}

/** Splits at the commas outside every parenthesis. */
function terms(list: string): string[] {
  let start = 0;
  return surface(list)
    .split(",")
    .map((part) => {
      const term = list.slice(start, start + part.length).trim();
      start += part.length + 1;
      return term;
    });
}

function outerQuery({ sql, tables }: SqlRequest): (Query & { grouped: boolean }) | undefined {
  const text = maskLiterals(sql).replaceAll('"', "").toLowerCase();
  if (/\b(?:union|except|intersect|recursive)\b/u.test(text)) return;
  const flat = surface(text);
  const from = flat.search(/\bselect\b/u);
  const to = flat.search(/\bfrom\b/u);
  if (from < 0 || to < from) return;
  return { text, tables, from, to, grouped: /\bgroup\s+by\b/u.test(flat) };
}

/** Rows repeated by a join would be added twice; only a grouping after it is checked elsewhere. */
function repeatsRows(text: string): boolean {
  return selects(text).some((statement) => {
    const flat = surface(statement);
    const relation = flat.slice(flat.search(/\bfrom\b/u)).split(/\b(?:where|order|limit)\b/u)[0]!;
    return /\bjoin\b|,/u.test(relation) && !/\bgroup\s+by\b/u.test(flat);
  });
}

export function sqlAdditive(request: SqlRequest, output: Output): string[] {
  const query = outerQuery(request);
  if (!query || (!query.grouped && repeatsRows(query.text))) return [];
  const { names } = output;
  const list = query.text
    .slice(query.from, query.to)
    .replace(/^select\s+(?:distinct\s+)?/u, "")
    .trim();
  const seen = new Set<number>();
  if (/^(?:\w+\.)?\*$/u.test(list))
    return names.filter((name) => columnAdds(name.toLowerCase(), { query, seen }));
  const listed = terms(list);
  if (listed.length !== names.length) return [];
  return names.filter((name, index) => {
    const alias = new RegExp(String.raw`\s+(?:as\s+)?${name.toLowerCase()}$`, "u");
    const expression = listed[index]!.replace(alias, "");
    // What a grouping lists without adding is one of its keys.
    if (query.grouped && !aggregates.test(expression)) return false;
    const people = argument(expression, /^count\s*\(/u);
    if (people !== undefined && /^distinct\b/u.test(people)) return disjoint(name, output);
    return adds({ expression, query, seen });
  });
}
