import { CalculationError } from "../codes.js";
import type { SqlRequest } from "./contract.js";
import { maskLiterals, selects, surface } from "./sql-text.js";
import { Workspace } from "./workspace.js";

const aggregate = /\b(?:(?:avg|sum|total)\s*\(|count\s*\((?!\s*distinct\b))/giu;
const unverified =
  "Não foi possível conferir as linhas da junção. Agregue cada fonte pela chave antes de juntar.";
export type Relation = { start: number; end: number; alias: string; source: string; key: string };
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
  const distinctRowsOnly = !/\b(?:sum|avg|total)\s*\(/iu.test(masked);
  if (blocks.length === 0) {
    if (tables.some((table) => table.joined && consumesMeasure(sql, table.name)))
      throw new CalculationError("calc_join_unproven", unverified);
    return;
  }
  for (const block of blocks) {
    if (distinctRowsOnly && /^\s*select\s+distinct\b/iu.test(block.projection)) continue;
    await verify(request, await probe(block, { request, prefix }));
  }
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
export function relations(sql: string): Relation[] {
  const found: Relation[] = [];
  const pattern =
    /\b(?:from|join)\s+(\w+|\(\s*\))(?:\s+(?:as\s+)?(?!where\b|join\b|inner\b|left\b|right\b|on\b|using\b|cross\b|outer\b|full\b|order\b|group\b|limit\b|having\b)(\w+))?/giu;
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
  if (found.length < 2) throw new CalculationError("calc_join_unproven", unverified);
  return found;
}
type Catalog = { inputs: Relation[]; columns: Map<Relation, string[]> };
const qualify =
  "Não foi possível identificar a coluna da junção. Qualifique a coluna com o nome da tabela ou seu alias.";
function owner(field: string, { inputs, columns }: Catalog): string {
  const candidates = inputs.filter((input) => columns.get(input)?.includes(field));
  if (candidates.length !== 1) throw new CalculationError("calc_sql_unknown_column", qualify);
  return candidates[0]!.alias.toLowerCase();
}
// Resolve value operands separately from the CASE condition. A condition can
// come from the many side while the summed value belongs to the one side.
function owners(expression: string, catalog: Catalog): Set<string> {
  const aliases = new Set<string>();
  const bare = expression
    .replaceAll('"', "")
    .replaceAll(/\b(\w+)\s*\.\s*[a-z_]\w*/gu, (_token, alias: string) => {
      aliases.add(alias);
      return " ";
    })
    .replaceAll(/\b[a-z_]\w*\s*\(/gu, "(");
  for (const match of bare.matchAll(/\b[a-z_]\w*\b/gu)) {
    const field = match[0];
    if (
      !/^(?:case|else|end|distinct|null|true|false|as|integer|real|text|numeric|and|or|not|is)$/u.test(
        field,
      )
    )
      aliases.add(owner(field, catalog));
  }
  return aliases;
}
function contributors(projection: string, { inputs, columns }: Catalog): Relation[] {
  const aliases = new Set<string>();
  const masked = maskLiterals(projection).toLowerCase();
  for (const match of masked.matchAll(aggregate)) {
    const start = match.index + match[0].length;
    const argument = masked.slice(start, start + closing(masked.slice(start)));
    const values = argument.replaceAll(/\bwhen\b.*?\bthen\b/gsu, " ");
    const names = owners(values, { inputs, columns });
    for (const name of names) aliases.add(name);
    if (names.size === 0) aliases.add(inputs[0]!.alias.toLowerCase());
  }
  if (aliases.size === 0) return projectedSources(masked, inputs);
  const selected = inputs.filter((input) => aliases.has(input.alias.toLowerCase()));
  if (selected.length !== aliases.size)
    throw new CalculationError("calc_join_unproven", unverified);
  return selected;
}
function closing(text: string): number {
  let depth = 0;
  for (const match of text.matchAll(/[()]/gu)) {
    if (match[0] === "(") depth++;
    else if (depth-- === 0) return match.index;
  }
  throw new CalculationError("calc_join_unproven", unverified);
}
type ProbeContext = { request: SqlRequest; prefix: string };
// Resolve derived columns through SQLite itself, retaining the original CTE scope.
async function sourceColumns(source: string, { request, prefix }: ProbeContext): Promise<string[]> {
  const { tables, signal } = request;
  const table = tables.find((item) => item.name.toLowerCase() === source.toLowerCase());
  if (table) return table.columns.map((column) => column.name.toLowerCase());
  const result = await new Workspace(tables, signal).verify(
    prefix + "SELECT * FROM " + source + " LIMIT 0",
  );
  if (result.status !== "ok" || result.truncated || result.rows.length > 0)
    throw new CalculationError("calc_sql_unknown_column", qualify);
  return result.columns.map((name) => name.toLowerCase());
}
type Probe = { sql: string; selected: Relation[] };
async function probe({ projection, relation }: Block, context: ProbeContext): Promise<Probe> {
  const inputs = relations(relation);
  const columns = new Map<Relation, string[]>();
  if (hasMeasure(projection)) {
    for (const input of inputs) columns.set(input, await sourceColumns(input.source, context));
  }
  const selected = contributors(projection, { inputs, columns });
  const checks = selected.map(({ alias, key }) => {
    const id = alias + "." + key;
    return "count(" + id + ")-count(distinct " + id + ") AS " + key;
  });
  return {
    sql: context.prefix + "SELECT " + checks.join(",") + " " + numbered(relation, selected),
    selected,
  };
}
export function numbered(relation: string, selected: Relation[]): string {
  for (const { start, end, source, alias, key } of selected.toReversed()) {
    relation =
      relation.slice(0, start) +
      "(SELECT *, row_number() OVER () AS " +
      key +
      ", count(*) OVER () AS " +
      key +
      "_size" +
      " FROM " +
      source +
      ") AS " +
      alias +
      relation.slice(end);
  }
  return relation;
}
async function verify({ tables, signal }: SqlRequest, { sql, selected }: Probe): Promise<void> {
  const result = await new Workspace(tables, signal).verify(sql);
  if (result.status !== "ok" || result.truncated || result.rows.length !== 1 || !result.rows[0])
    throw new CalculationError("calc_join_unproven", unverified);
  for (const [field, value] of Object.entries(result.rows[0])) {
    if (!(Number(value) > 0)) continue;
    const alias = selected.find((item) => item.key === field)?.alias ?? "";
    const source = /^[a-zA-Z_]\w{0,127}$/u.test(alias) ? " de " + alias : " da fonte";
    throw new CalculationError(
      "calc_join_repeats_rows",
      "A junção repetiu linhas" +
        source +
        ". Agrupe a outra tabela pela chave antes do JOIN. Para testar apenas existência, use WHERE EXISTS.",
    );
  }
}
function hasMeasure(projection: string): boolean {
  return [...maskLiterals(projection).matchAll(aggregate)].length > 0;
}
function alreadyReduced(projection: string, outer: boolean): boolean {
  if (hasMeasure(projection)) return false;
  return outer || /\bcount\s*\(\s*distinct\b/iu.test(maskLiterals(projection));
}

// A downstream aggregate can read any projected relation, including the
// right hand side. With unqualified columns, verify every potential source.
function projectedSources(masked: string, inputs: Relation[]): Relation[] {
  const terms = masked.replace(/^\s*select\s+(?:distinct\s+)?/iu, "").split(",");
  const owners = new Set(terms.map((term) => /^\s*(\w+)\./u.exec(term)?.[1]));
  if (owners.has(undefined)) return inputs;
  const selected = inputs.filter((input) => owners.has(input.alias.toLowerCase()));
  return selected.length > 0 ? selected : inputs;
}

// Ignore unrelated scalar subqueries such as MAX over a lookup table.
export function consumesMeasure(sql: string, name: string): boolean {
  return selects(sql).some((statement) => {
    const flat = surface(statement).toLowerCase();
    const source = flat.search(/\bfrom\b/u);
    return (
      source >= 0 &&
      flat.slice(source).split(/\W+/u).includes(name) &&
      hasMeasure(statement.slice(flat.search(/\bselect\b/u), source))
    );
  });
}
