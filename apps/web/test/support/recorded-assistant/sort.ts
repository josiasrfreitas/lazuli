import type {
  AssistantCell as Cell,
  AssistantColumn as Column,
  AssistantRow as Row,
} from "@lazuli/api";

import { formatCell, present } from "../../../src/features/assistant/columns";

type Order = { column: Column; direction: "asc" | "desc" };

/** Numbers and dates keep their own order; everything else follows the words on the screen. */
function compare([left, right]: readonly [Cell, Cell], column: Column): number {
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (present(column).kind === "date") return String(left).localeCompare(String(right));
  return formatCell(left, column).localeCompare(formatCell(right, column), "pt-BR");
}

/** The whole result in the asked order. Equal rows keep their place and blanks always end it. */
export function sortRows(rows: readonly Row[], { column, direction }: Order): readonly Row[] {
  const sign = direction === "desc" ? -1 : 1;
  return rows.toSorted((left, right) => {
    const first = left[column.name] ?? null;
    const second = right[column.name] ?? null;
    if (first === null || second === null) return Number(first === null) - Number(second === null);
    return sign * compare([first, second], column);
  });
}
