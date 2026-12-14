import type { Row } from "../catalog-blocks/spec";
import type { ViewRead } from "./views";

/** Display names and order for category values; the values themselves are never changed. */
export function presentRows(read: ViewRead, rows: readonly Row[]): Row[] {
  const relabel = read.relabel ?? {};
  const named = rows.map((row) => {
    const next: Record<string, Row[string]> = { ...row };
    for (const [column, labels] of Object.entries(relabel)) {
      const value = row[column];
      if (typeof value === "string") next[column] = labels[value] ?? value;
    }
    return next;
  });
  const { order } = read;
  if (order === undefined) return named;
  const rank = (row: Row): number => {
    const index = order.values.indexOf(String(row[order.column]));
    return index === -1 ? order.values.length : index;
  };
  return named.toSorted((left, right) => rank(left) - rank(right));
}
