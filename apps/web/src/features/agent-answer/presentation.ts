import { categoryLabel } from "../catalog-blocks/chart-rows";
import { validForms, type Dimension, type Form, type Result } from "./contract";
import { amount, values } from "./matrix";

const MAX_COMPARISON_ROWS = 30;
const MAX_PIVOT_COLUMNS = 5;

export function observed(result: Result): Result {
  return {
    ...result,
    rows: result.rows.filter((row) => result.measures.some((field) => amount(row, field) !== null)),
  };
}

export function groupAxis(result: Result): Dimension | undefined {
  const first = result.dimensions[0]!;
  const second = result.dimensions[1]!;
  if (result.dimensions.length !== 2 || result.measures.length !== 1) return;
  const left = values(result, first).length;
  const right = values(result, second).length;
  if (left * right >= 2 * result.rows.length && Math.min(left, right) > 1) {
    if (right === result.rows.length && left < right) return first;
    if (left === result.rows.length && right < left) return second;
  }
  if (right > MAX_PIVOT_COLUMNS) return first;
}

export function scatterPoints(
  result: Result,
): { horizontal: number; vertical: number; label: string }[] {
  return result.rows.flatMap((row) => {
    const horizontal = amount(row, result.measures[0]!);
    const vertical = amount(row, result.measures[1]!);
    return horizontal === null || vertical === null
      ? []
      : [{ horizontal, vertical, label: categoryLabel(row[result.dimensions[0]!.name]) }];
  });
}

export function preferredForm(
  result: Result,
  {
    relationship,
    suggested,
  }: { relationship?: boolean | undefined; suggested?: string | undefined } = {},
): Form {
  const options = validForms(result);
  if (options.includes("scatter")) {
    const count = scatterPoints(result).length;
    if (count < 2 || suggested === "table") return "table";
    const threshold = relationship && suggested === "scatter" ? 1 : MAX_COMPARISON_ROWS;
    return count > threshold ? "scatter" : "table";
  }
  if (groupAxis(observed(result))) return "pivot";
  return options.find((form) => form === suggested) ?? options[0]!;
}
