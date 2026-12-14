import type { StaffUser } from "../../trpc/context.js";
import type { CatalogResult } from "../../catalog/run.js";
import type { QueryOutputs } from "../../catalog/model/query.js";
import type { JsonValue } from "../../catalog/definition.js";
import { validateFacts } from "../exposure/access.js";
import { startAudit, type ReadAudit } from "../exposure/audit.js";
import { available } from "../discovery/model-index.js";
import { functions } from "../query/expressions/index.js";
import { forms } from "../query/request.js";
import { MAX_DIMENSIONS, MAX_GROUPS } from "../../catalog/datasets/receivables.js";

const message = "Consulta indisponível.";
const refusal: QueryOutputs = {
  forInterface: { status: "invalid", message },
  forModel: { code: "invalid", message },
};

export async function executeChatDataset(
  plan: {
    access: StaffUser;
    read: ((staff: StaffUser, input: JsonValue) => Promise<CatalogResult>) | undefined;
  },
  call: { input: JsonValue; calls: ReadAudit[]; simulate: boolean },
): Promise<QueryOutputs> {
  const { input } = call;
  const request = validateFacts({ staffUser: plan.access, client: "chat" }, input);
  const record = startAudit(input);
  call.calls.push(record);
  if (!request) return refusal;
  record.outcome = "error";
  if (!plan.read || call.simulate) return refusal;
  try {
    const result = await plan.read(plan.access, input);
    if (result.status === "ok") {
      record.input.rowCount = result.rows.length;
      record.outcome = "ok";
      return { forInterface: result, forModel: result.model };
    }
    if (result.status !== "error") record.outcome = "denied";
  } catch {
    // Keep the same external refusal even when storage fails.
  }
  return refusal;
}

const text = { type: "string" } as const;
const choices = (values: readonly string[]): { type: "string"; enum: string[] } => ({
  ...text,
  enum: [...values],
});
const closed = (
  properties: Record<string, object>,
  required = Object.keys(properties),
): {
  type: "object";
  properties: Record<string, object>;
  required: string[];
  additionalProperties: boolean;
} => ({
  type: "object" as const,
  properties,
  required,
  additionalProperties: false,
});
export function chatSchema(
  access: StaffUser,
  keys: string[],
): Parameters<typeof import("ai").jsonSchema>[0] {
  const { fields, sources, axes } = available(access);
  const metrics = fields.map((metric) => metric.name);
  const names = axes.map((axis) => axis.name);
  const node = { $ref: "#/$defs/node" };
  const period = closed({ from: text, to: text });
  const sort = closed({
    column: choices([...names, ...metrics]),
    direction: choices(["asc", "desc"]),
  });
  const input = closed(
    {
      facts: { type: "array", items: choices(sources.map((source) => source.name)) },
      measures: { type: "array", minItems: 1, items: choices(metrics) },
      groupBy: { type: "array", maxItems: MAX_DIMENSIONS, items: choices(names) },
      expressions: { type: "array", maxItems: 16, items: closed({ as: text, expr: node }) },
      form: choices(forms),
      period,
      sort,
      limit: { type: "integer", minimum: 1, maximum: MAX_GROUPS },
      ...(sources.some((entry) => entry.name === "parcela")
        ? {
            filters: {
              type: "array",
              maxItems: 2,
              items: {
                anyOf: [
                  closed({
                    column: choices(["situacao"]),
                    operator: choices(["eq"]),
                    value: choices(["OVERDUE", "PAID", "UPCOMING", "DUE_THIS_MONTH"]),
                  }),
                  closed({
                    column: choices(["pagador"]),
                    operator: choices(["eq"]),
                    value: { type: "string", format: "uuid" },
                  }),
                ],
              },
            },
          }
        : {}),
    },
    ["measures", "groupBy"],
  );
  return {
    type: "object" as const,
    properties: { key: choices([...keys, "recebiveis"]), input: { type: "object" as const } },
    required: ["key", "input"],
    additionalProperties: false,
    anyOf: [
      closed({ key: choices(["recebiveis"]), input }),
      closed({ key: choices(keys), input: { type: "object" } }),
    ],
    $defs: {
      node: {
        anyOf: [
          choices(metrics),
          { type: "number" as const },
          closed({
            fn: choices(functions),
            args: { type: "array", minItems: 1, maxItems: 2, items: node },
          }),
        ],
      },
    },
  };
}
