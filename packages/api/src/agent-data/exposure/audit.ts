import { datasetClass } from "../../catalog/dataset.js";
import { requestSchema, type DatasetRequest } from "../../catalog/datasets/receivables.js";
import type { JsonValue } from "../../catalog/definition.js";
export type ReadAudit = {
  toolName: string;
  dataClass: string | null;
  outcome: "ok" | "denied" | "error";
  input: Record<string, JsonValue>;
};
function auditShape(request: DatasetRequest): Record<string, JsonValue> {
  const sort = request.sort;
  return {
    dataset: request.dataset,
    groupBy: request.groupBy,
    measures: request.measures.map((name) => "parcela." + name),
    filters: request.filters.map((filter) => filter.column),
    limit: request.limit,
    hasPeriod: Boolean(request.period),
    ...(sort
      ? {
          sort: {
            column: request.groupBy.some((name) => name === sort.column)
              ? sort.column
              : "parcela." + sort.column,
            direction: sort.direction,
          },
        }
      : {}),
  };
}

export function startAudit(input: JsonValue, validated?: DatasetRequest): ReadAudit {
  const parsed = validated
    ? { success: true as const, data: validated }
    : requestSchema.safeParse(input);
  return {
    toolName: "recebiveis",
    outcome: "denied",
    dataClass: parsed.success ? datasetClass(parsed.data) : null,
    input: parsed.success ? auditShape(parsed.data) : {},
  };
}
