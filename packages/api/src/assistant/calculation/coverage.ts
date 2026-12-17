import type { Context } from "./contract.js";
import { businessValue, shiftDay } from "./dates.js";
import type { JsonValue } from "../../catalog/definition.js";
import type { Result, Row, Coverage } from "../result.js";

type Predicate = {
  column: string;
  op: string;
  value: JsonValue;
  source?: string | undefined;
  uncertain?: boolean;
};
function text(value: JsonValue | undefined): string {
  if (Array.isArray(value)) return value.map((item) => (item === null ? "" : text(item))).join(",");
  if (value && typeof value === "object") return "[object Object]";
  return String(value);
}
const day = /^\d{4}-\d\d-\d\d$/;
const norm = (itemValue: JsonValue): string =>
  text(itemValue).normalize("NFD").replaceAll(/\p{M}/gu, "").trim().toLowerCase();
const same = (leftValue: JsonValue, rightValue: JsonValue): boolean =>
  leftValue === rightValue ||
  (leftValue !== null && rightValue !== null && norm(leftValue) === norm(rightValue)) ||
  (typeof leftValue === "boolean" && Number(leftValue) === rightValue);
const pretty = (scope: string): string =>
  day.test(scope) ? scope.replace(/^(....)-(..)-(..)$/, "$3/$2/$1") : scope;
export class OutOfScope extends Error {}

export function source(table: Result, id: string): Coverage[] {
  if (table.coverage) return table.coverage;
  return [{ id, name: table.name, filters: table.filters }];
}

const monthWidth = 7;
const dateWidth = 10;
function dateBound(column: string, sourceName: string): boolean {
  return column === "data" || column === "mes" || (column === "fim" && sourceName === "contratos");
}
function beyondDates({ filters, name }: Coverage, { column, op, value }: Predicate): boolean {
  const bound = dateBound(column, name);
  if (!bound || typeof value !== "string") return false;
  const width = column === "mes" ? monthWidth : dateWidth;
  if (value.length !== width) return false;
  const from = column === "fim" ? filters.fimDe : filters.de;
  const to = column === "fim" ? filters.fimAte : filters.ate;
  return beyondBounds(
    { op, value },
    {
      lo: typeof from === "string" ? from.slice(0, width) : null,
      hi: typeof to === "string" ? to.slice(0, width) : null,
    },
  );
}
function beyondBounds(
  { op, value }: { op: string; value: string },
  { lo, hi }: { lo: string | null; hi: string | null },
): boolean {
  if (lo && belowLowerBound({ op, value }, lo)) return true;
  if (hi && ["eq", "gte"].includes(op) && value > hi) return true;

  if (op === "gt" && hi) return value >= hi;
  return op === "ne" && lo === value && hi === value;
}
function belowLowerBound({ op, value }: { op: string; value: string }, lo: string): boolean {
  return (["eq", "lte"].includes(op) && value < lo) || (op === "lt" && value <= lo);
}
function excludes(candidate: JsonValue, { op, value }: Predicate): boolean {
  if (op === "eq") return !same(candidate, value);
  if (op === "ne") return same(candidate, value);
  if (op === "contains") return !norm(candidate).includes(norm(value));
  if (
    typeof candidate !== "string" ||
    typeof value !== "string" ||
    !day.test(candidate) ||
    !day.test(value)
  )
    return false;
  return dateMismatch({ candidate, value }, op);
}
function dateMismatch(
  { candidate, value }: { candidate: string; value: string },
  op: string,
): boolean {
  switch (op) {
    case "gt": {
      return candidate <= value;
    }
    case "gte": {
      return candidate < value;
    }
    case "lt": {
      return candidate >= value;
    }
    case "lte": {
      return candidate > value;
    }
    default: {
      return false;
    }
  }
}
function outside(scope: Coverage, predicate: Predicate): boolean {
  if (beyondDates(scope, predicate)) return true;
  const { column } = predicate;
  const { filters } = scope;
  if (column === "dias_da_turma") return false;
  if (!Object.hasOwn(filters, column)) return false;
  const itemValue = filters[column]!;
  if (column === "data" && !day.test(text(itemValue))) return false;
  if (
    ["turmas", "horarios"].includes(scope.name) &&
    ["professor", "estagio", "turma", "dia"].includes(column)
  )
    return false;
  return excludesFilter(itemValue, predicate);
}
function excludesFilter(itemValue: JsonValue, predicate: Predicate): boolean {
  if (itemValue !== null && typeof itemValue === "object" && !Array.isArray(itemValue))
    return false;
  const allowed = Array.isArray(itemValue) ? itemValue : [itemValue];
  return allowed.every((candidate) => excludes(candidate, predicate));
}
function failure({ id, scope }: { id: string; scope: Coverage }, predicate: Predicate): OutOfScope {
  const { column, value } = predicate,
    filters = scope.filters;
  const range = column === "data" && filters.de === filters.ate && typeof filters.de === "string";
  const desc = range ? pretty(text(filters.de)) : JSON.stringify(filters);
  const change =
    column === "data" && day.test(text(value)) && scope.name.startsWith("lista_")
      ? "de=" + text(value) + " ate=" + text(value)
      : column + "=" + text(value);
  return new OutOfScope(
    id +
      " só tem " +
      desc +
      "; leia " +
      scope.name +
      " com " +
      change +
      " antes de calcular. Fora do recorte não significa zero.",
  );
}
function stepsFilters(input: JsonValue | undefined, tables: Result[]): Predicate[] {
  let items: JsonValue | undefined;
  try {
    items = typeof input === "string" ? (JSON.parse(input) as JsonValue) : input;
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];
  const predicates: Predicate[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item) || typeof item.op !== "string")
      break;

    const filter = filterPredicate(item, tables);
    if (filter) predicates.push(filter);
  }
  return predicates;
}
function filterPredicate(item: Record<string, JsonValue>, tables: Result[]): Predicate | undefined {
  if (
    item.op === "filter" &&
    typeof item.test === "string" &&
    item.value !== undefined &&
    typeof item.column === "string"
  ) {
    const [, right, field] = /^(r\d+)_(.+)$/.exec(item.column) ?? [];
    const origin = right
      ? tables.find((table) => table.name === right)
      : tables.find((table) => table.columns.some((column) => column.name === item.column));
    return {
      column: field ?? item.column,
      op: item.test,
      value: item.value,
      source: (origin ?? tables[0])?.name,
    };
  }
  return;
}
const maxPredicateLength = 32_000;
// Only a positive, literal comparison in a simple WHERE is conclusive before execution.
// For compound queries keep the original sources and inspect empty/zero results only.
function sqlFilters(input: JsonValue | undefined, tables: Result[]): Predicate[] {
  if (typeof input !== "string" || input.length > maxPredicateLength) return [];
  const literals: string[] = [];
  const sql = input
    .replaceAll(
      /'(?:''|[^'])*'/g,
      (scope) => "@" + (literals.push(scope.slice(1, -1).replaceAll("''", "'")) - 1),
    )
    .replaceAll(/"([A-Za-z_]\w*)"/g, "$1")
    .toLowerCase();
  const where = sql.search(/\bwhere\b/);
  if (where < 0) return [];
  const complex =
    tables.length > 1 ||
    /\b(with|or|union|except|intersect|join|not|case|having)\b/.test(sql) ||
    (sql.match(/\bselect\b/g) ?? []).length !== 1;
  const aliases = sqlAliases(tables, sql);
  const head = sql.slice(where).split(/\b(?:group by|order by|limit)\b/)[0]!;
  return comparisonsIn(head, { aliases, literals, complex });
}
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

function comparisonsIn(
  head: string,
  {
    aliases,
    literals,
    complex,
  }: { aliases: Map<string, string>; literals: string[]; complex: boolean },
): Predicate[] {
  const predicates: Predicate[] = [];
  const literal = (term: string): JsonValue => {
    if (term.startsWith("@")) return literals[Number(term.slice(1))]!;
    if (term === "true") return true;
    if (term === "false") return false;
    return Number(term);
  };
  const comparisons =
    /\b(where|and|or)\b\s*\(*\s*(?:(date|lower|upper|trim)\s*\(\s*)?(?:(\w+)\.)?(\w+)\s*\)?\s*(?:(==|!=|<>|>=|<=|=|<|>)\s*(@\d+|true|false|-?\d+(?:\.\d+)?)|between\s+(@\d+)\s+and\s+(@\d+)|in\s*\(\s*((?:@\d+\s*,\s*)*@\d+)\s*\))(?=\s*(?:\)|;|$|\b(?:and|or|group|order|limit)\b))/g;
  // Each match starts with a logical connector, never inside a literal or projection.
  for (const match of head.matchAll(comparisons)) {
    const [, connector, fn, qualifier, column, op, itemValue, lo, hi, list] = match;
    if (!column) continue;
    if (qualifier && !aliases.has(qualifier)) continue;
    const base = {
      column,
      source: qualifier ? aliases.get(qualifier) : undefined,
      uncertain: complex || (!!fn && fn !== "date") || connector === "or",
    };

    const term = comparison({ op, itemValue, lo, hi, list }, literal);
    if (term) predicates.push({ ...base, ...term });
  }
  return predicates;
}
function comparison(
  { op, itemValue, lo, hi, list }: Record<string, string | undefined>,
  literal: (term: string) => JsonValue,
): Pick<Predicate, "op" | "value"> | undefined {
  if (lo && hi) return { op: "between", value: [literal(lo), literal(hi)] };
  if (list) return { op: "in", value: list.split(/\s*,\s*/).map((term) => literal(term)) };
  if (op && itemValue) return { op: operators[op]!, value: literal(itemValue) };
  return;
}
export function coverage(
  input: Record<string, JsonValue>,
  {
    tables,
    engine,
    rows,
    groups,
  }: { tables: Result[]; engine: string; rows?: Row[]; groups?: Context["groups"] },
): Coverage[] {
  const predicates =
    engine === "steps" ? stepsFilters(input.steps, tables) : sqlFilters(input.sql, tables);
  const scopes = tables.map((table) =>
    source(table, table.name).map((scope) => ({ ...scope, filters: { ...scope.filters } })),
  );
  const empty =
    rows &&
    rows.every((record) =>
      Object.values(record).every(
        (itemValue) => itemValue === 0 || itemValue === null || itemValue === false,
      ),
    );
  for (const predicate of predicates) {
    if (predicate.uncertain && !empty) continue;
    const selected = tables.flatMap((table, index) =>
      predicate.source && table.name !== predicate.source ? [] : scopes[index]!,
    );
    if (selected.length === 0) continue;

    applyPredicate(onCalendar(predicate), {
      selected,
      groups,
      id: predicate.source ?? tables[0]!.name,
    });
  }
  return [...new Map(scopes.flat().map((scope) => [JSON.stringify(scope), scope])).values()];
}
function applyPredicate(
  predicate: Predicate,
  { selected, id, groups }: { selected: Coverage[]; id: string; groups: Context["groups"] },
): void {
  const multiple = ["between", "in"].includes(predicate.op);
  const requested =
    multiple && Array.isArray(predicate.value) ? predicate.value : [predicate.value];
  for (const itemValue of requested) {
    const term = {
      ...predicate,
      op: multiple ? "eq" : predicate.op,
      value: itemValue,
    };
    verifyScope(term, { selected, id, groups });
  }
  if (predicate.uncertain || selected.length !== 1) return;
  const filters = selected[0]!.filters;

  if (predicate.column === "data") narrowDates(filters, { predicate, requested });
  if (["eq", "in"].includes(predicate.op) && !groupReference(filters[predicate.column]))
    filters[predicate.column] = predicate.value;
}
function narrowDates(
  filters: Coverage["filters"],
  { predicate, requested }: { predicate: Predicate; requested: JsonValue[] },
): void {
  if (predicate.op === "between") {
    filters.de = requested[0]!;
    filters.ate = requested[1]!;
  }
  if (predicate.op === "eq") {
    filters.de = predicate.value;
    filters.ate = predicate.value;
  }
  const boundary = inclusive(predicate);
  if (boundary.op === "gte" && (!filters.de || text(boundary.value) > text(filters.de)))
    filters.de = boundary.value;
  if (boundary.op === "lte" && (!filters.ate || text(boundary.value) < text(filters.ate)))
    filters.ate = boundary.value;
}
function sqlAliases(tables: Result[], sql: string): Map<string, string> {
  const aliases = new Map(tables.map((table) => [table.name, table.name]));
  for (const [, table, alias] of sql.matchAll(/\b(?:from|join)\s+(r\d+)\s+(?:as\s+)?(\w+)/g)) {
    if (alias && table && !/^(where|on|group|join|order|limit)$/.test(alias))
      aliases.set(alias, table);
  }

  return aliases;
}

function inclusive(predicate: Predicate): Predicate {
  if (typeof predicate.value !== "string" || !day.test(predicate.value)) return predicate;
  if (predicate.op === "gt")
    return { ...predicate, op: "gte", value: shiftDay(predicate.value, 1) };
  if (predicate.op === "lt")
    return { ...predicate, op: "lte", value: shiftDay(predicate.value, -1) };
  return predicate;
}

function onCalendar(predicate: Predicate): Predicate {
  const { value } = predicate;
  return {
    ...predicate,
    value: Array.isArray(value) ? value.map((item) => businessValue(item)) : businessValue(value),
  };
}
function groupReference(value: JsonValue | undefined): boolean {
  if (Array.isArray(value)) return value.some((item) => groupReference(item));
  return typeof value === "string" && /^GRUPO_\d+$/iu.test(value);
}
function members(value: JsonValue, groups: Context["groups"]): JsonValue[] {
  if (Array.isArray(value)) return value.flatMap((item) => members(item, groups));
  if (typeof value === "string" && groupReference(value))
    return [...(groups?.get(value.toUpperCase()) ?? [])];
  return [value];
}
function verifyScope(
  term: Predicate,
  { selected, id, groups }: { selected: Coverage[]; id: string; groups: Context["groups"] },
): void {
  const { column } = term;
  const values = members(term.value, groups);
  const excluded = selected.every((scope) => {
    const saved = scope.filters[column];
    if (!groupReference(saved)) return values.every((value) => outside(scope, { ...term, value }));
    const allowed = members(saved!, groups);
    return values.every((value) => excludesFilter(allowed, { ...term, value }));
  });
  if (!excluded) return;
  const scope = selected[0]!;
  const saved = scope.filters[column];
  if (groupReference(saved))
    throw new OutOfScope(id + " só tem " + text(saved) + ". Fora do recorte não significa zero.");
  throw failure({ id, scope }, term);
}

export function uncertainFilter(sql: string, tables: Result[]): boolean {
  if (/<>|!=|\bnot\s+in\b/iu.test(sql)) return true;
  const predicates = sqlFilters(sql, tables);
  if (predicates.length > 0 && predicates.every((item) => !item.uncertain)) return false;
  return !simpleClauses(sql);
}

// A qualified comparison or a null check restricts the named relation
// explicitly, even when several relations participate in a join.
function simpleClauses(sql: string): boolean {
  const masked = sql
    .replaceAll(/'(?:''|[^'])*'/gu, "?")
    .replaceAll(/\b(?:not\s+)?exists\s*\(\s*select\b[^()]*\)/giu, "membership=1");
  const comparison =
    /^(?:\w+\.)?\w+\s*(?:is\s+(?:not\s+)?null|(?:<=|>=|<>|!=|==|[=<>])\s*(?:\?|[-+]?\d+(?:\.\d+)?|true|false))$/iu;
  return masked
    .split(/\bwhere\b/iu)
    .slice(1)
    .every((part) => {
      const condition = part.split(/\b(?:union|group|order|limit|having)\b/iu)[0]!;
      return condition.split(/\band\b/iu).every((term) => comparison.test(term.trim()));
    });
}
