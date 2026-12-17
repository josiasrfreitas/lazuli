import { resolveQuantity } from "../../../src/chat/quantities.js";
import type { Evidence } from "../../../src/chat/evidence.js";
import { normalize, type Answer, type Question } from "./grader.js";

export function scalarRows(text: string, memory: Evidence[] = []): Answer["rows"] {
  const [item] = memory;
  if (
    !item ||
    memory.length !== 1 ||
    item.displayed ||
    item.axes.length ||
    item.fields.length !== 1 ||
    item.rows.length !== 1 ||
    item.omitted ||
    item.withheld
  )
    return [];
  const field = item.fields[0]!;
  if (typeof item.rows[0]?.[field.name] !== "number") return [];
  const sources = new Map([["1", item]]);
  for (const row of ["0", "total"]) {
    if (row === "total" && item.totals[field.name] !== item.rows[0][field.name]) continue;
    const { label, value } = resolveQuantity("1:" + row + ":" + field.name, sources);
    const exact = label + value;
    if (
      text
        .split(/\n|(?<=[.!?])\s+/u)
        .some((sentence) => sentence === exact || sentence === exact + ".")
    )
      return normalize(item.rows);
  }
  return [];
}
export function scalarAnswer(scenario: Question, answer: Answer): Answer {
  if (
    answer.form !== "text" ||
    answer.rows.length ||
    !answer.scalar?.length ||
    !scenario.forms.includes("number") ||
    scenario.rows.length !== 1 ||
    scenario.behavior !== "answer"
  )
    return answer;
  return { ...answer, form: "number", rows: answer.scalar };
}
