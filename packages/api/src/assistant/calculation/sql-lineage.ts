import { CalculationError } from "../codes.js";
import { traceDerivedJoin } from "./sql-projection.js";
import { requireProof, consumesMeasure } from "./sql-proof.js";
import type { Result, Row } from "../result.js";
import type { SqlRequest } from "./contract.js";
import { Workspace } from "./workspace.js";
import { maskLiterals, surface, withFilter } from "./sql-text.js";
import {
  requireOrigins,
  missingOrigins,
  retainJoinMarker,
  type Origin,
  checkIdentity,
  joined,
  origin,
  projectOrigins,
  rowCountLabel,
} from "./lineage.js";
import { tracksInstallments } from "./installments.js";

type Source = { alias: string; table: Result; key: string };
type Measure = { source: Source; field: string };
type Plan = { sources: Source[]; select: string; from: number; masked: string };
function sourcesOf(masked: string, tables: Result[]): Source[] {
  const sources: Source[] = [];
  for (const [, id, alias] of masked.matchAll(
    /\b(?:from|join)\s+(r\d+)(?:\s+(?:as\s+)?(?!where\b|join\b|inner\b|left\b|right\b|on\b|using\b|cross\b|outer\b|order\b|group\b|limit\b|having\b)(\w+))?/gi,
  )) {
    const table = tables.find((item) => item.name === id!.toLowerCase());
    if (table)
      sources.push({
        alias: (alias ?? id)!.toLowerCase(),
        table,
        key: "internal_source_" + sources.length,
      });
  }
  return sources;
}
function plan({ sql, tables }: SqlRequest): Plan | undefined {
  const masked = maskLiterals(sql).toLowerCase();
  if (
    !/^\s*select\b/.test(masked) ||
    /\b(union|except|intersect|over|having)\b/.test(masked) ||
    (masked.match(/\bselect\b/g) ?? []).length !== 1
  )
    return;
  const from = masked.search(/\bfrom\b/);
  if (from < 0) return;
  const sources = sourcesOf(masked, tables);
  if (sources.length === 0) return;
  return { sources, select: masked.slice(0, from), from, masked };
}
function sourceFor(
  sources: Source[],
  { qualifier, field }: { qualifier: string | undefined; field: string },
): Source | undefined {
  const candidates = sources.filter(
    ({ alias, table }) =>
      (!qualifier || alias === qualifier) &&
      table.columns.some((column) => column.name.toLowerCase() === field),
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}
function measures({ select, sources }: Plan): Measure[] {
  const result: Measure[] = [];
  for (const [, qualifier, field, label] of select.matchAll(
    /\b(?:sum|avg|count)\s*\(\s*(?:(\w+)\.)?(\w+|\*)\s*\)(?:\s+(?:as\s+)?(\w+))?/g,
  )) {
    if (field === "*" && rowCountLabel(label ?? "")) continue;
    const source = field === "*" ? sources[0] : sourceFor(sources, { qualifier, field: field! });
    if (source) result.push({ source, field: field! });
  }
  return result;
}
function original({ table, key }: Source, record: Row): Row | undefined {
  return table.rows[Number(record[key]) - 1];
}
function check(rows: Row[], { source, field }: Measure): void {
  const seen = new Set<symbol>();
  const name = source.table.columns.find((column) => column.name.toLowerCase() === field)?.name;
  for (const row of rows) {
    const input = original(source, row);
    if (!input || (name && (input[name] ?? null) === null)) continue;
    const identity = origin(input, name);
    checkIdentity(seen, { identity, column: name ? source.alias + "." + field : "origem" });
  }
}
function projection({ select, sources }: Plan, columns: string[]): Map<string, Measure> {
  const fields = new Map<string, Measure>();
  for (const name of columns) {
    const pattern = /^(?:select\s+)?(?:(\w+)\.)?(\w+)(?:\s+(?:as\s+)?(\w+))?$/;
    const reference = select
      .split(",")
      .map((term) => pattern.exec(term.trim()))
      .find((match) => match && (match[3] ?? match[2]) === name.toLowerCase());
    const field = reference?.[2] ?? name.toLowerCase();
    const source = sourceFor(sources, { qualifier: reference?.[1], field });
    if (source) fields.set(name, { source, field });
  }
  return fields;
}
function remember(parsed: Plan, { rows, output }: { rows: Row[]; output: Row[] }): void {
  const { sources } = parsed;
  const fields = projection(parsed, Object.keys(output[0] ?? {}));
  for (const [index, row] of rows.entries()) {
    const first = original(sources[0]!, row);
    if (!first) continue;
    const columns = new Map<string, Origin>();
    for (const [name, { source, field }] of fields) {
      const input = original(source, row);
      if (input) columns.set(name, origin(input, field));
    }
    projectOrigins(output[index]!, { first, fields: columns, joined: sources.length > 1 });
  }
}
function trackProjection({ select, masked, sources }: Plan): boolean {
  if (/\b(group\s+by|count|sum|avg|min|max)\b/.test(masked) || !select) return false;
  return (
    sources.length > 1 ||
    sources.some(
      ({ table }) => tracksInstallments(table.rows) || table.rows.some((row) => joined(row)),
    )
  );
}
function identityQuery({ sql }: SqlRequest, { sources, from, masked }: Plan): string {
  const end = masked.search(/\b(group\s+by|order\s+by|limit)\b/);
  const relation = sql
    .slice(from, end < 0 ? undefined : end)
    .trim()
    .replace(/;$/, "");
  return (
    "SELECT " +
    sources.map(({ alias, key }) => alias + "._rowid_ AS " + key).join(",") +
    " " +
    (withFilter(sql, relation) ?? relation)
  );
}
export async function checkJoin(request: SqlRequest, output: Row[]): Promise<string[]> {
  const parsed = await checkedPlan(request);
  preserveJoinedRows(request, output);
  if (!parsed) {
    await checkDerived(request, output);
    return [];
  }
  const { sources } = parsed;
  const track = trackProjection(parsed) && !sources.some(({ table }) => missingOrigins(table.rows));
  const checks = measures(parsed);
  if (!track && !needsCheck(sources, checks)) return projectedAdditive(parsed, { output });
  const query = track ? projectionQuery(request, parsed) : identityQuery(request, parsed);
  const result = await new Workspace(request.tables, request.signal).verify(query);
  if (result.status !== "ok" || result.truncated)
    throw new CalculationError(
      "calc_join_lost_rows",
      "Não foi possível conferir as linhas de origem. Reduza o recorte.",
    );
  let indexed: Row[] | undefined;
  if (track) {
    const rows = alignProjection(parsed, { rows: result.rows, output });
    validateProjection(rows, output);
    indexed = rows;
    remember(parsed, { rows, output });
  }
  for (const measure of checks) check(result.rows, measure);
  return projectedAdditive(parsed, { output, indexed });
}
function projectionQuery({ sql }: SqlRequest, { from, sources }: Plan): string {
  const ids = sources.map(({ alias, key }) => alias + "._rowid_ AS " + key);
  return sql.slice(0, from) + ", " + ids.join(",") + " " + sql.slice(from).trim().replace(/;$/, "");
}

function validateProjection(indexed: Row[], output: Row[]): void {
  const same =
    indexed.length === output.length &&
    output.every((row, index) =>
      Object.entries(row).every(([key, value]) => indexed[index]?.[key] === value),
    );
  if (!same)
    throw new CalculationError(
      "calc_join_lost_rows",
      "Não foi possível conferir as linhas de origem. Reduza o recorte.",
    );
}

function needsCheck(sources: Source[], checks: Measure[]): boolean {
  return (
    checks.length > 0 && (sources.length > 1 || sources[0]!.table.rows.some((row) => joined(row)))
  );
}

// If SQL cannot be mapped back to individual rows, keep the join marker and
// require a fresh calculation before an identity-sensitive aggregate.
function preserveJoinedRows({ sql, tables }: SqlRequest, rows: Row[]): void {
  const masked = maskLiterals(sql);
  if (/\b(?:sum|count|avg)\s*\(/iu.test(masked)) {
    const flat = surface(sql);
    const outer = masked.slice(flat.search(/\bselect\b/iu));
    if (
      /\bjoin\b/iu.test(flat) &&
      !/\b(?:sum|count|avg|min|max)\s*\(/iu.test(outer.split(/\bfrom\b/iu)[0]!)
    )
      retainJoinMarker(rows);
    for (const table of tables) if (consumesMeasure(sql, table.name)) requireOrigins(table.rows);
    return;
  }
  if (/\b(?:min|max)\s*\(/iu.test(masked)) return;
  const projected = maskMembership(masked).replaceAll('"', "");
  const inherited = sourcesOf(projected, tables).some(({ table }) => table.joined);
  if (inherited || /\bjoin\b/iu.test(projected)) retainJoinMarker(rows);
}

// A table used only as a membership filter supplies no output rows.
function maskMembership(sql: string): string {
  return sql.replaceAll(/\b(?:in|exists)\s*\(\s*select\b[^()]*\)/giu, " ");
}
// Adding row identifiers can separate values collapsed by SELECT DISTINCT.
// As in the typed distinct step, retain the first contributor of each key.
function alignProjection(
  { select }: Plan,
  { rows, output }: { rows: Row[]; output: Row[] },
): Row[] {
  if (!/\bselect\s+distinct\b/iu.test(select)) return rows;
  const names = Object.keys(output[0] ?? {});
  const key = (row: Row): string => JSON.stringify(names.map((name) => row[name]));
  const first = new Map<string, Row>();
  for (const row of rows) if (!first.has(key(row))) first.set(key(row), row);
  return output.map((row) => first.get(key(row)) ?? {});
}

async function checkedPlan(request: SqlRequest): Promise<Plan | undefined> {
  const parsed = plan(request);
  const checks = parsed ? measures(parsed) : [];
  const explicit =
    parsed?.select.match(
      /\bcount\s*\(\s*\*\s*\)\s+(?:as\s+)?(?:linhas(?:_da)?_juncao|joined_rows)\b/giu,
    )?.length ?? 0;
  await requireProof(request, checks.length + explicit);
  return parsed;
}
async function checkDerived(request: SqlRequest, output: Row[]): Promise<void> {
  if (output.some((row) => joined(row))) await traceDerivedJoin(request, output);
}

// A matching output name alone proves nothing: an expression can reuse a source alias.
function projectedAdditive(
  parsed: Plan,
  { output, indexed }: { output: Row[]; indexed?: Row[] | undefined },
): string[] {
  const { select, sources } = parsed;
  // DISTINCT drops the rows that repeat, and their values with them.
  if (/\bgroup\s+by\b|^\s*select\s+distinct\b/u.test(parsed.masked)) return [];
  const relation = surface(parsed.masked.slice(parsed.from)).split(
    /\b(?:where|order|limit)\b/u,
  )[0]!;
  // A comma join or unrecognized relation has no verified row ids for every input.
  if (
    relation.includes(",") ||
    (relation.match(/\b(?:from|join)\b/gu) ?? []).length !== sources.length
  )
    return [];
  const fields = select.replace(/^\s*select\s+/u, "").trim();
  if (sources.length === 1 && /^(?:\w+\.)?\*$/u.test(fields))
    return sources[0]!.table.additive ?? [];
  const names = Object.keys(output[0] ?? {});
  const terms = surface(fields).split(",");
  if (terms.length !== names.length) return [];
  let offset = 0;
  return terms.flatMap((term, index) => {
    const expression = fields.slice(offset, offset + term.length).trim();
    offset += term.length + 1;
    const match = /^(?:(\w+)\.)?(\w+)(?:\s+(?:as\s+)?\w+)?$/u.exec(expression);
    if (!match) return [];
    const source = sourceFor(sources, { qualifier: match[1], field: match[2]! });
    if (!source?.table.additive?.some((name) => name.toLowerCase() === match[2])) return [];
    const name = names[index]!;
    return sources.length === 1 || uniqueOrigins(indexed, source.key) ? [name] : [];
  });
}

function uniqueOrigins(rows: Row[] | undefined, key: string): boolean {
  return !!rows && new Set(rows.map((row) => row[key])).size === rows.length;
}
