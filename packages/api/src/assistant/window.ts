import { shownColumn, wordFor, type SourceLabels } from "./presentation.js";
import type { ResultRequest, ResultWindow } from "./answer.js";
import type { Aliases } from "./aliases.js";
import type { Result, Row, Cell } from "./result.js";
import { SourceError } from "./sources/contract.js";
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
    labels,
  }: { result: Result; aliases: Aliases; labels: Record<string, SourceLabels> },
): ResultWindow {
  const { columns, sort, offset, limit } = request;
  const available = new Map(result.columns.map((column) => [column.name, column]));
  const deliver = (text: string): string => {
    const shown = aliases.deliver(text);
    if (shown.unknown.length > 0) throw new SourceError("Referência indisponível.");
    return shown.text;
  };
  const selected = columns.map((key) => {
    const column = available.get(key);
    if (!column) throw new SourceError("Coluna indisponível.");
    const shown = shownColumn(column, { result, labels });
    return shown.label === undefined ? shown : { ...shown, label: deliver(shown.label) };
  });
  const project = (row: Row): Row =>
    Object.fromEntries(
      columns.map((key): [string, Cell] => {
        const value = row[key] ?? null;
        return [key, typeof value === "string" ? deliver(value) : value];
      }),
    );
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
