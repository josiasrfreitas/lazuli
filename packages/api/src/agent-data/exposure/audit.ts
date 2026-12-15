import type { JsonValue } from "../../catalog/definition.js";
import { schema } from "../query/request.js";
import { classes } from "./access.js";
import type { Node } from "../query/expressions/index.js";
export type ReadAudit = {
  toolName: string;
  dataClass: string | null;
  outcome: "ok" | "denied" | "error";
  input: Record<string, JsonValue>;
};
function structure(node: Node): JsonValue {
  if (typeof node !== "object") return typeof node;
  return { fn: node.fn, args: node.args.map(structure) };
}
export function startAudit(input: JsonValue): ReadAudit {
  const parsed = schema.safeParse(input);
  const record: ReadAudit = {
    toolName: "recebiveis",
    outcome: "denied",
    dataClass: null,
    input: {},
  };
  if (!parsed.success) return record;
  const request = parsed.data;
  const required = classes(request);
  record.dataClass = required.includes("revenue-totals") ? "revenue-totals" : required[0]!;
  record.input = {
    dataset: request.dataset,
    groupBy: request.groupBy,
    measures: request.measures,
    dataClasses: required,
    filters: [...request.filters, ...(request.axisFilters ?? [])].map((entry) => entry.column),
    limit: request.limit,
    hasPeriod: Boolean(request.period),
    ...(request.sort ? { sort: request.sort } : {}),
    ...(request.expressions
      ? { expressions: request.expressions.map((entry) => structure(entry.expr)) }
      : {}),
  };
  return record;
}
