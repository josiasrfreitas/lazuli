import { businessValue } from "./dates.js";
import type { Cell, Row } from "../result.js";
import { check, compare } from "./metrics.js";
import type { Filter } from "./steps.js";
const scheduleTests = new Set(["in", "eq", "ne"]);
function normalize(candidate: string): string {
  return candidate
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/[- ]feira$/, "");
}
function matchesDay(step: Filter, text: string): boolean {
  const days = new Set(text.split(",").map((day) => normalize(day)));
  const terms = Array.isArray(step.value) ? step.value : [step.value];
  const match = terms.some(
    (day) => typeof day === "string" && (text === day || days.has(normalize(day))),
  );
  return step.test === "ne" ? !match : match;
}
export function validateFilter(step: Filter, rows: Row[]): void {
  const { value, test, column: columnName } = step;
  check(
    ["eq", "ne", "in", "contains", "gt", "gte", "lt", "lte"].includes(test) && value !== undefined,
    "Use test eq/ne/in/contains/gt/gte/lt/lte com value, ou isnull/notnull sem value.",
  );
  if (test === "in")
    check(
      Array.isArray(value),
      "in exige lista de valores em value. Para comparar dois resultados, inclua ambos em ids e use join pela coluna comum.",
    );
  validateSample(step, rows.find((row) => (row[columnName] ?? null) !== null)?.[columnName]);
}
function validateSample({ test, value }: Filter, sample: Cell | undefined): void {
  if ((sample ?? null) !== null) {
    if (test === "contains")
      check(
        typeof sample === "string" && typeof value === "string",
        "Use contains somente com textos.",
      );
    for (const itemValue of test === "in" ? (value as Cell[]) : [value])
      check(
        itemValue === null || typeof itemValue === typeof sample,
        "Compare valores do mesmo tipo da coluna (" + typeof sample + ").",
      );
  }
}
export function matchesFilter(step: Filter, record: Row): boolean {
  const { value, test, column } = step;
  const current = businessValue(record[column] ?? null);
  if (column === "dias_da_turma" && typeof current === "string" && scheduleTests.has(test))
    return matchesDay(step, current);
  if (test === "in") return (value as Cell[]).includes(current);
  if (test === "contains") return typeof current === "string" && current.includes(value as string);
  if (test === "eq") return current === value;
  if (test === "ne") return current !== value;
  return ordered(step, current);
}
function ordered({ test, value }: Filter, current: Cell): boolean {
  if (current === null || value === null) return false;
  check(typeof current === typeof value, "Compare valores do mesmo tipo.");
  const comparison = compare(current, value as Cell);
  switch (test) {
    case "gt": {
      return comparison > 0;
    }
    case "gte": {
      return comparison >= 0;
    }
    case "lt": {
      return comparison < 0;
    }
    default: {
      return comparison <= 0;
    }
  }
}
export function onBusinessDay(step: Filter): Filter {
  const value = Array.isArray(step.value)
    ? step.value.map((item) => businessValue(item))
    : businessValue(step.value);
  return { ...step, value };
}
