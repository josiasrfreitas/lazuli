import { CalculationError } from "../codes.js";
import { rejectAmbiguous } from "./ambiguous-column.js";
import type { Cell, Result, Row } from "../result.js";
const precision = 10;
const centsPerReal = 100;
export function check(
  ok: boolean | number | string | Result | undefined | null,
  hint: string,
): asserts ok {
  if (!ok) throw new CalculationError("calc_steps_invalid", hint);
}
export const safe = (name: string | undefined): name is string =>
  typeof name === "string" &&
  /^[a-zA-Z_][a-zA-Z0-9_.]{0,127}$/u.test(name) &&
  !Object.hasOwn(Object.prototype, name);
export function pick(row: Row, names: string[]): Row {
  return Object.fromEntries(names.map((fieldName) => [fieldName, row[fieldName] ?? null]));
}
export function key(row: Row, names: string[]): string {
  return JSON.stringify(names.map((fieldName) => row[fieldName] ?? null));
}
export function grouped(
  rows: Row[],
  { by, signal }: { by: string[]; signal: AbortSignal | undefined },
): Row[][] {
  const groups = new Map<string, Row[]>();
  if (by.length === 0) groups.set("[]", []);
  for (const row of rows) {
    signal?.throwIfAborted();
    const field = key(row, by);
    if (!groups.has(field)) groups.set(field, []);
    groups.get(field)!.push(row);
  }
  return [...groups.values()];
}
export function num(itemValue: Cell | undefined): number {
  check(
    typeof itemValue === "number" && Number.isFinite(itemValue),
    "Escolha uma medida numérica não nula.",
  );
  return itemValue;
}
export function round(itemValue: number): number {
  check(
    Number.isFinite(itemValue) && Math.abs(itemValue) <= Number.MAX_SAFE_INTEGER,
    "Valor fora do intervalo exato.",
  );
  return Number(itemValue.toFixed(precision));
}
export function metric(spec: string, names: string[]) {
  check(typeof spec === "string", "Use count ou função:coluna.");
  const [op, col, ...rest] = spec.split(":");
  if (spec === "count") return (rows: Row[]) => rows.length;
  check(
    col &&
      names.includes(col) &&
      rest.length === 0 &&
      ["sum", "avg", "count", "distinct", "min", "max"].includes(op!),
    "Use sum, avg, count, distinct, min ou max sobre uma coluna existente: " + names.join(", "),
  );
  return (rows: Row[]) => {
    rejectAmbiguous([col], { names, rows });
    const values = rows
      .map((row) => row[col])
      .filter((itemValue) => itemValue !== null && itemValue !== undefined);
    if (op === "distinct") return new Set(values).size;
    if (op === "count") return values.length;
    if (values.length === 0) return null;
    const numbers = values.map((value) => num(value));
    if (op === "min") return Math.min(...numbers);
    if (op === "max") return Math.max(...numbers);
    // Sum integer cents when all values have at most two decimal places.
    const cents = numbers.every(
      (itemValue) => Math.round(itemValue * centsPerReal) / centsPerReal === itemValue,
    );
    const total = numbers.reduce(
      (leftValue, rightValue) =>
        leftValue + (cents ? Math.round(rightValue * centsPerReal) : rightValue),
      0,
    );
    if (cents) check(Number.isSafeInteger(total), "Total em centavos excede o intervalo exato.");
    const sum = cents ? total / centsPerReal : total;
    return round(op === "avg" ? sum / numbers.length : sum);
  };
}
export function compare(leftValue: Cell, rightValue: Cell): number {
  if (leftValue === rightValue) return 0;
  if (leftValue === null) return -1;
  if (rightValue === null) return 1;
  return leftValue < rightValue ? -1 : 1;
}
