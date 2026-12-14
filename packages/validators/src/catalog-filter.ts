import { z } from "zod";

export const catalogFilterSchema = z.strictObject({
  column: z.string().min(1),
  op: z.enum(["=", "!=", "<", "<=", ">", ">="]),
  value: z.union([z.string(), z.number()]),
});

export type CatalogWhere = z.infer<typeof catalogFilterSchema>[];

type Row = Readonly<Record<string, string | number | null>>;

function matches(row: Row, condition: CatalogWhere[number]): boolean {
  const cell = row[condition.column];
  if (cell === null || cell === undefined) return false;
  switch (condition.op) {
    case "=": {
      return cell === condition.value;
    }
    case "!=": {
      return cell !== condition.value;
    }
    case "<": {
      return cell < condition.value;
    }
    case "<=": {
      return cell <= condition.value;
    }
    case ">": {
      return cell > condition.value;
    }
    case ">=": {
      return cell >= condition.value;
    }
  }
}

export function filterCatalogRows(rows: readonly Row[], where: CatalogWhere | undefined): Row[] {
  if (where === undefined || where.length === 0) return [...rows];
  return rows.filter((row) => where.every((condition) => matches(row, condition)));
}
