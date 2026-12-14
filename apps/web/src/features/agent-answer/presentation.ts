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

export function preferredForm(
  result: Result,
  { question = "", suggested }: { question?: string; suggested?: string | undefined } = {},
): Form {
  const options = validForms(result);
  if (options.includes("scatter")) {
    const relationship =
      /correlaç|relação entre|associação entre|dispersão|relaciona|impacto de/iu.test(question);
    if (relationship) return "scatter";
    if (suggested === "table") return "table";
    return result.rows.length > MAX_COMPARISON_ROWS ? "scatter" : "table";
  }
  if (options.includes("pivot") && groupAxis(observed(result))) return "pivot";
  return options.find((form) => form === suggested) ?? options[0]!;
}
