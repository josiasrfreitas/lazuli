import { shownColumn, wordFor, type SourceLabels } from "./presentation.js";
import type { ResultRequest, ResultWindow } from "./answer.js";
import type { Aliases } from "./aliases.js";
import type { Result, Row, Cell } from "./result.js";
import { sources } from "./sources/index.js";
import { aliasPattern, personKinds, SourceError, type Column } from "./sources/contract.js";
type Role = "person" | "document" | "class" | "technical";
function declaredRole(column: Column): Role | undefined {
  if (column.filter === "person" || column.filter === "document") return column.filter;
  if (column.classReference) return "class";
  return column.unit === "reference" ? "technical" : undefined;
}
// A calculated column may retain a declared name (including a join prefix).
// Renamed or ambiguous calculated columns still require an independent grant.
function role(sourceName: string, key: string): Role | undefined {
  const field = sourceName === "calcular" ? key.replace(/^r\d+_/u, "") : key;
  const roles = new Set<Role | undefined>();
  for (const source of sources) {
    if (source.key !== sourceName && sourceName !== "calcular") continue;
    const column = source.columns[field];
    if (!column) continue;
    roles.add(declaredRole(column));
  }
  return roles.size === 1 ? [...roles][0] : undefined;
}
const patterns = {
  person: new RegExp("^(?:" + personKinds.join("|") + ")_[0-9]+$", "u"),
  document: /^DOCUMENTO_\d+$/u,
  class: /^TURMA_\d+$/u,
  technical: /^REF_\d+$/u,
};
export function grants(result: Result): Set<string> {
  const tokens = new Set<string>();
  for (const { name } of result.columns) {
    const kind = role(result.name, name);
    if (!kind || kind === "technical") continue;
    for (const row of result.rows) {
      const value = row[name];
      if (typeof value === "string" && patterns[kind].test(value)) tokens.add(value);
    }
  }
  return tokens;
}
const unavailable = "Referência indisponível";
/** People or classes that a calculation gathered in one cell. Each still needs its own grant. */
const separators = /\s*[,;\n]\s*/gu;
const reference = "(?:" + personKinds.join("|") + "|TURMA)_[0-9]+";
const referenceList = new RegExp(
  "^" + reference + String.raw`(?:\s*[,;\n]\s*` + reference + ")+$",
  "u",
);
function listed(value: string, aliases: Aliases): string {
  const shown = aliases.deliver(value.replaceAll(separators, ", "));
  return shown.unknown.length > 0 ? unavailable : shown.text;
}
function inferredRole(value: string, sourceName: string): Role | undefined {
  if (sourceName !== "calcular") return undefined;
  for (const kind of ["person", "document", "class", "technical"] as const)
    if (patterns[kind].test(value)) return kind;
  return undefined;
}
function projector(result: Result, aliases: Aliases): (key: string, value: Cell) => Cell {
  const kinds = new Map(result.columns.map(({ name }) => [name, role(result.name, name)]));
  const labels = new Map<string, Map<string, string>>();
  return (key: string, value: Cell): Cell => {
    if (typeof value !== "string") return value;
    const kind = kinds.get(key) ?? inferredRole(value, result.name);
    if (!kind) return aliasPattern.test(value) ? unavailable : value;
    if (!patterns[kind].test(value)) return unavailable;
    if (kind === "technical") {
      const records = labels.get(key) ?? new Map<string, string>();
      const label = records.get(value) ?? "Registro " + String(records.size + 1);
      records.set(value, label);
      labels.set(key, records);
      return label;
    }
    const shown = aliases.deliver(value);
    if (shown.unknown.length > 0) return unavailable;
    return shown.text;
  };
}
const collator = new Intl.Collator("pt-BR", { numeric: true });
function compare(left: Cell, right: Cell): number {
  if (typeof left === "number" && typeof right === "number") return left - right;
  return collator.compare(String(left ?? ""), String(right ?? ""));
}
export function page(
  request: ResultRequest,
  {
    result,
    aliases,
    labels = {},
  }: { result: Result; aliases: Aliases; labels?: Record<string, SourceLabels> },
): ResultWindow {
  const { columns, sort, offset, limit } = request;
  const available = new Map(result.columns.map((column) => [column.name, column]));
  // A pivot may be labelled by a person; without a grant it says so, like any other cell.
  const deliver = (text: string): string => {
    const shown = aliases.deliver(text);
    return shown.unknown.length > 0 ? unavailable : shown.text;
  };
  const selected = columns.map((key) => {
    const column = available.get(key);
    if (!column) throw new SourceError("Coluna indisponível.");
    const shown = shownColumn(column, { result, labels });
    // SQL can only name a crosstab column after the reference it stands for.
    if (shown.label === undefined && aliasPattern.test(key) && patterns.person.test(key))
      return { ...shown, label: deliver(key) };
    return shown.label === undefined ? shown : { ...shown, label: deliver(shown.label) };
  });
  const single = projector(result, aliases);
  const display = (key: string, value: Cell): Cell =>
    result.name === "calcular" && typeof value === "string" && referenceList.test(value)
      ? listed(value, aliases)
      : single(key, value);
  const project = (row: Row): Row =>
    Object.fromEntries(columns.map((key) => [key, display(key, row[key] ?? null)]));
  const rows = result.rows.map(project);
  if (sort) {
    if (!columns.includes(sort.column)) throw new SourceError("Ordenação indisponível.");
    const values = selected.find((column) => column.name === sort.column)?.values;
    const sortKey = (row: Row): Cell => {
      const value = row[sort.column] ?? null;
      return typeof value === "string" ? wordFor(value, values) : value;
    };
    rows.sort(
      (left, right) => compare(sortKey(left), sortKey(right)) * (sort.direction === "asc" ? 1 : -1),
    );
  }
  return {
    name: result.name,
    filters: {},
    columns: selected,
    rows: rows.slice(offset, offset + limit),
    total: result.total,
    cut: result.cut,
    ...(result.totals ? { totals: project(result.totals) } : {}),
  };
}
