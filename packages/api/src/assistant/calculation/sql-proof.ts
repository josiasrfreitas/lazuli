import type { SqlRequest } from "./contract.js";
import { maskLiterals, selects, surface } from "./sql-text.js";
import { Workspace } from "./workspace.js";

const aggregate = /\b(?:(?:avg|sum|total)\s*\(|count\s*\((?!\s*distinct\b))/giu;
const unverified =
  "Não foi possível conferir as linhas da junção. Agregue cada fonte pela chave antes de juntar.";
type Relation = { start: number; end: number; alias: string; source: string; key: string };
type Block = { projection: string; relation: string };

// For derived tables, number the actual rows entering each join, after any
// earlier grouping. Count only matches surviving ON and WHERE, before GROUP BY.
export async function requireProof(request: SqlRequest, proved: number): Promise<void> {
  const { sql, tables } = request;
  const masked = maskLiterals(sql);
  const expected = [...masked.matchAll(aggregate)].length;
  if (expected === 0 || expected === proved) return;
  const top = surface(sql);
  const prefix = sql.slice(0, top.search(/\bselect\b/iu));
  const blocks = selects(sql).flatMap((statement, index) => joinedBlocks(statement, index === 0));
  if (blocks.length === 0) {
    if (
      tables.some(
        (table) => table.joined && masked.toLowerCase().split(/\W+/u).includes(table.name),
      )
    )
      throw new Error(unverified);
    return;
  }
  for (const block of blocks) await verify(request, prefix + probe(block));
}

function joinedBlocks(statement: string, outer: boolean): Block[] {
  const flat = surface(statement);
  const blocks: Block[] = [];
  for (const match of flat.matchAll(/\bselect\b/giu)) {
    const start = match.index;
    const from = flat.slice(start).search(/\bfrom\b/iu);
    if (from < 0) continue;
    if (alreadyReduced(statement.slice(start, start + from), outer)) continue;
    const rest = flat.slice(start + from);
    const end = rest.search(
      /\b(?:group\s+by|order\s+by|having|limit|union|except|intersect)\b|;/iu,
    );
    const relation = statement.slice(start + from, end < 0 ? undefined : start + from + end);
    if (/\bjoin\b/iu.test(surface(relation)))
      blocks.push({ projection: statement.slice(start, start + from), relation });
  }
  return blocks;
}
function relations(sql: string): Relation[] {
  const found: Relation[] = [];
  const pattern =
    /\b(?:from|join)\s+(\w+|\(\s*\))(?:\s+(?:as\s+)?(?!where\b|join\b|inner\b|left\b|right\b|on\b|using\b|cross\b|outer\b|full\b)(\w+))?/giu;
  for (const match of surface(sql).matchAll(pattern)) {
    const start = match.index + match[0].indexOf(match[1]!);
    const source = sql.slice(start, start + match[1]!.length);
    found.push({
      start,
      end: match.index + match[0].length,
      alias: match[2] ?? source,
      source,
      key: "internal_id_" + found.length,
    });
  }
  if (found.length < 2) throw new Error(unverified);
  return found;
}
function contributors(projection: string, inputs: Relation[]): Relation[] {
  const aliases = new Set<string>();
  const masked = maskLiterals(projection).toLowerCase();
  for (const match of masked.matchAll(aggregate)) {
    const start = match.index + match[0].length;
    const argument = masked.slice(start, start + closing(masked.slice(start)));
    const values = argument.replaceAll(/\bwhen\b.*?\bthen\b/gsu, " ");
    const names = [...values.matchAll(/\b(\w+)\./gu)].map((item) => item[1]!);
    for (const name of names) aliases.add(name);
    if (names.length === 0 && /\b[a-z_]\w*\b/iu.test(values) && !/^\s*case\b/iu.test(values))
      return inputs;
    if (names.length === 0) aliases.add(inputs[0]!.alias.toLowerCase());
  }
  if (aliases.size === 0) return [inputs[0]!];
  const selected = inputs.filter((input) => aliases.has(input.alias.toLowerCase()));
  if (selected.length !== aliases.size) throw new Error(unverified);
  return selected;
}
function closing(text: string): number {
  let depth = 0;
  for (const match of text.matchAll(/[()]/gu)) {
    if (match[0] === "(") depth++;
    else if (depth-- === 0) return match.index;
  }
  throw new Error(unverified);
}
function probe({ projection, relation }: Block): string {
  const inputs = relations(relation);
  const selected = contributors(projection, inputs);
  const checks = selected.map(({ alias, key }) => {
    const id = alias + "." + key;
    return "count(" + id + ")-count(distinct " + id + ") AS " + key;
  });
  for (const { start, end, source, alias, key } of selected.toReversed()) {
    relation =
      relation.slice(0, start) +
      "(SELECT *, row_number() OVER () AS " +
      key +
      " FROM " +
      source +
      ") AS " +
      alias +
      relation.slice(end);
  }
  return "SELECT " + checks.join(",") + " " + relation;
}
async function verify({ tables, signal }: SqlRequest, sql: string): Promise<void> {
  const result = await new Workspace(tables, signal).query(sql);
  if (result.status !== "ok" || !result.rows[0]) throw new Error(unverified);
  if (Object.values(result.rows[0]).some((value) => Number(value) > 0))
    throw new Error(
      "A junção repetiu linhas da fonte. Agregue a outra tabela pela chave antes de juntar.",
    );
}
function hasMeasure(projection: string): boolean {
  return [...maskLiterals(projection).matchAll(aggregate)].length > 0;
}
function alreadyReduced(projection: string, outer: boolean): boolean {
  if (hasMeasure(projection)) return false;
  return outer || /\bcount\s*\(\s*distinct\b/iu.test(maskLiterals(projection));
}
