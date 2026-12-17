import { displayedValue } from "./presentation.js";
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
  { result, aliases }: { result: Result; aliases: Aliases },
): ResultWindow {
  const { columns, sort, offset, limit } = request;
  const available = new Map(result.columns.map((column) => [column.name, column]));
  const selected = columns.map((key) => {
    const column = available.get(key);
    if (!column) throw new SourceError("Coluna indisponível.");
    return column;
  });
  const project = (row: Row): Row =>
    Object.fromEntries(
      columns.map((key): [string, Cell] => {
        const value = row[key] ?? null;
        if (typeof value !== "string") return [key, value];
        const shown = aliases.deliver(value);
        if (shown.unknown.length > 0) throw new SourceError("Referência indisponível.");
        return [key, shown.text];
      }),
    );
  const rows = result.rows.map(project);
  if (sort) {
    if (!columns.includes(sort.column)) throw new SourceError("Ordenação indisponível.");
    const sortKey = (row: Row): Cell => {
      const value = row[sort.column] ?? null;
      return typeof value === "string"
        ? displayedValue({ source: result.name, column: sort.column }, value)
        : value;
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
