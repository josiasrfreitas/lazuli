import type { SqlRequest } from "./contract.js";
import { plainStatement, type Shape } from "./sql-terms.js";
import { additiveColumns } from "./units.js";

/*
 * Which columns of a SELECT add up: only a whole SUM(column) over a column that adds up, or a whole
 * COUNT. Anything else has no proof, whatever its name says and however close it looks.
 */

function adds(shape: Shape, { tables }: SqlRequest): boolean {
  if (shape.kind !== "aggregate" || shape.distinct) return false;
  if (shape.call === "count") return true;
  if (shape.call !== "sum") return false;
  // The same name in two results must add up in both: no guess at which one was meant.
  const holders = tables.filter((table) =>
    table.columns.some(({ name }) => name.toLowerCase() === shape.name),
  );
  return (
    holders.length > 0 &&
    holders.every((table) =>
      additiveColumns(table).some((name) => name.toLowerCase() === shape.name),
    )
  );
}

export function sqlAdditive(request: SqlRequest, names: string[]): string[] {
  const statement = plainStatement(request.sql);
  // DISTINCT may drop a group whose sum repeats another's.
  if (!statement || statement.distinct) return [];
  return names.filter((name) => {
    const found = statement.terms.filter((term) => term.name === name.toLowerCase());
    return found.length === 1 && adds(found[0]!.shape, request);
  });
}
