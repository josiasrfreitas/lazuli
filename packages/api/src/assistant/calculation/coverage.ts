import type { JsonValue } from "../../catalog/definition.js";
import type { Result, Row, Coverage } from "../result.js";

type Predicate = {
  column: string;
  op: string;
  value: JsonValue;
  source?: string | undefined;
  uncertain?: boolean;
};
const day = /^\d{4}-\d\d-\d\d$/;
const norm = (v: unknown) => String(v).normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const same = (a: unknown, b: unknown) =>
  a === b ||
  (a != null && b != null && norm(a) === norm(b)) ||
  (typeof a === "boolean" && Number(a) === b);
const pretty = (s: string) => (day.test(s) ? s.split("-").reverse().join("/") : s);
export class OutOfScope extends Error {}

export function source(t: Result, id: string): Coverage[] {
  if (t.coverage) return t.coverage;
  return [{ id, name: t.name, filters: t.filters }];
}

function outside(s: Coverage, { column, op, value }: Predicate) {
  const f = s.filters;
  const bound =
    column === "data" || column === "mes" || (column === "fim" && s.name === "contratos");
  if (bound && typeof value === "string") {
    const from = column === "fim" ? f.fimDe : f.de,
      to = column === "fim" ? f.fimAte : f.ate;
    const width = column === "mes" ? 7 : 10;
    const lo = typeof from === "string" ? from.slice(0, width) : null;
    const hi = typeof to === "string" ? to.slice(0, width) : null;
    if (
      value.length === width &&
      ((lo && ((["eq", "lte"].includes(op) && value < lo) || (op === "lt" && value <= lo))) ||
        (hi && ((["eq", "gte"].includes(op) && value > hi) || (op === "gt" && value >= hi))) ||
        (op === "ne" && lo === value && hi === value))
    )
      return true;
  }
  if (column === "dias_da_turma") return false;
  if (!Object.hasOwn(f, column)) return false;
  const v = f[column];
  if (column === "data" && !day.test(String(v))) return false;
  if (
    (s.name === "turmas" || s.name === "horarios") &&
    ["professor", "estagio", "turma", "dia"].includes(column)
  )
    return false;
  if (v !== null && typeof v === "object" && !Array.isArray(v)) return false;
  const allowed = Array.isArray(v) ? v : [v];
  return allowed.every((x) => {
    if (op === "eq") return !same(x, value);
    if (op === "ne") return same(x, value);
    if (op === "contains") return !norm(x).includes(norm(value));
    if (typeof x === "string" && typeof value === "string" && day.test(x) && day.test(value)) {
      return op === "gt"
        ? x <= value
        : op === "gte"
          ? x < value
          : op === "lt"
            ? x >= value
            : op === "lte"
              ? x > value
              : false;
    }
    return false;
  });
}

function failure(id: string, s: Coverage, p: Predicate) {
  const { column, value } = p,
    f = s.filters;
  const range = column === "data" && f.de === f.ate && typeof f.de === "string";
  const desc = range ? pretty(String(f.de)) : JSON.stringify(f);
  const change =
    column === "data" && day.test(String(value)) && s.name.startsWith("lista_")
      ? "de=" + value + " ate=" + value
      : column + "=" + String(value);
  return new OutOfScope(
    id +
      " só tem " +
      desc +
      "; leia " +
      s.name +
      " com " +
      change +
      " antes de calcular. Fora do recorte não significa zero.",
  );
}
function stepsFilters(input: unknown, tables: Result[]) {
  let items;
  try {
    items = typeof input === "string" ? JSON.parse(input) : input;
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];
  const predicates: Predicate[] = [];
  for (const item of items) {
    if (!item || typeof item.op !== "string") break;
    if (item.op === "filter" && typeof item.column === "string") {
      const [, right, field] = /^(r\d+)_(.+)$/.exec(item.column) ?? [];
      const origin = right
        ? tables.find((t) => t.name === right)
        : tables.find((t) => t.columns.some((c) => c.name === item.column));
      predicates.push({
        column: field ?? item.column,
        op: item.test,
        value: item.value,
        source: origin?.name ?? tables[0]?.name,
      });
    }
  }
  return predicates;
}

// Only a positive, literal comparison in a simple WHERE is conclusive before execution.
// For compound queries keep the original sources and inspect empty/zero results only.
function sqlFilters(input: unknown, tables: Result[]): Predicate[] {
  if (typeof input !== "string" || input.length > 32000) return [];
  const literals: string[] = [];
  const sql = input
    .replace(
      /'(?:''|[^'])*'/g,
      (s) => "@" + (literals.push(s.slice(1, -1).replaceAll("''", "'")) - 1),
    )
    .replace(/"([A-Za-z_]\w*)"/g, "$1")
    .toLowerCase();
  const where = sql.search(/\bwhere\b/);
  if (where < 0) return [];
  const complex =
    tables.length > 1 ||
    /\b(with|or|union|except|intersect|join|not|case|having)\b/.test(sql) ||
    (sql.match(/\bselect\b/g) ?? []).length !== 1;
  const aliases = new Map(tables.map((t) => [t.name, t.name]));
  for (const [, table, alias] of sql.matchAll(/\b(?:from|join)\s+(r\d+)\s+(?:as\s+)?(\w+)/g)) {
    if (alias && table && !/^(where|on|group|join|order|limit)$/.test(alias))
      aliases.set(alias, table);
  }
  const predicates: Predicate[] = [];
  const operators: Record<string, string> = {
    "=": "eq",
    "==": "eq",
    "<>": "ne",
    "!=": "ne",
    ">": "gt",
    ">=": "gte",
    "<": "lt",
    "<=": "lte",
  };
  const literal = (s: string) =>
    s.startsWith("@")
      ? literals[Number(s.slice(1))]!
      : s === "true"
        ? true
        : s === "false"
          ? false
          : Number(s);
  const head = sql.slice(where).split(/\b(?:group by|order by|limit)\b/)[0]!;
  const comparisons =
    /\b(where|and|or)\b\s*\(*\s*(?:(date|lower|upper|trim)\s*\(\s*)?(?:(\w+)\.)?(\w+)\s*\)?\s*(?:(==|!=|<>|>=|<=|=|<|>)\s*(@\d+|true|false|-?\d+(?:\.\d+)?)|between\s+(@\d+)\s+and\s+(@\d+)|in\s*\(\s*((?:@\d+\s*,\s*)*@\d+)\s*\))(?=\s*(?:\)|;|$|\b(?:and|or|group|order|limit)\b))/g;
  // Each match starts with a logical connector, never inside a literal or projection.
  for (const m of head.matchAll(comparisons)) {
    const [, connector, fn, qualifier, column, op, v, lo, hi, list] = m;
    if (!column || (qualifier && !aliases.has(qualifier))) continue;
    const base = {
      column,
      source: qualifier ? aliases.get(qualifier) : undefined,
      uncertain: complex || !!fn || connector === "or",
    };
    if (lo && hi) predicates.push({ ...base, op: "between", value: [literal(lo), literal(hi)] });
    else if (list)
      predicates.push({ ...base, op: "in", value: list.split(/\s*,\s*/).map(literal) });
    else if (op && v) predicates.push({ ...base, op: operators[op]!, value: literal(v) });
  }
  return predicates;
}
export function coverage(
  input: Record<string, unknown>,
  tables: Result[],
  engine: string,
  rows?: Row[],
): Coverage[] {
  const predicates =
    engine === "steps" ? stepsFilters(input.steps, tables) : sqlFilters(input.sql, tables);
  const scopes = tables.map((t) =>
    source(t, t.name).map((s) => ({ ...s, filters: { ...s.filters } })),
  );
  const empty =
    rows &&
    (!rows.length ||
      rows.every((r) => Object.values(r).every((v) => v === 0 || v === null || v === false)));
  for (const p of predicates) {
    if (p.uncertain && !empty) continue;
    const selected = tables.flatMap((t, i) => (p.source && t.name !== p.source ? [] : scopes[i]!));
    if (!selected.length) continue;
    const requested =
      (p.op === "between" || p.op === "in") && Array.isArray(p.value) ? p.value : [p.value];
    for (const v of requested) {
      const term = { ...p, op: p.op === "between" || p.op === "in" ? "eq" : p.op, value: v };
      if (selected.every((s) => outside(s, term)))
        throw failure(p.source ?? tables[0]!.name, selected[0]!, term);
    }
    if (p.uncertain || selected.length !== 1) continue;
    const f = selected[0]!.filters;
    if (p.column === "data") {
      if (p.op === "between") {
        f.de = requested[0];
        f.ate = requested[1];
      }
      if (p.op === "eq") {
        f.de = p.value;
        f.ate = p.value;
      }
      if (p.op === "gte" && (!f.de || String(p.value) > String(f.de))) f.de = p.value;
      if (p.op === "lte" && (!f.ate || String(p.value) < String(f.ate))) f.ate = p.value;
    }
    if (p.op === "eq" || p.op === "in") f[p.column] = p.value;
  }
  return [...new Map(scopes.flat().map((s) => [JSON.stringify(s), s])).values()];
}
