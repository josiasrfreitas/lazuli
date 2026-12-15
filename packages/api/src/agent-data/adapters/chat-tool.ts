import { calendarMonths } from "../semantic/period.js";
import { rejection } from "../../catalog/rejection.js";
import { canReformulate, explain } from "../exposure/rejection.js";
import { pathsFor } from "../semantic/relationships.js";
import type { OnAggregate } from "../query/compile.js";
import { pendingLabels, permittedQueues } from "../../dashboard/index.js";
import type { CatalogEntry } from "../../catalog/listing.js";
import { MAX_ROW_LIMIT } from "../../catalog/input.js";
import type { StaffUser } from "../../trpc/context.js";
import type { CatalogResult } from "../../catalog/run.js";
import type { QueryOutputs } from "../../catalog/model/query.js";
import type { JsonValue } from "../../catalog/definition.js";
import { validateFacts } from "../exposure/access.js";
import { startAudit, type ReadAudit } from "../exposure/audit.js";
import { available, fixedItems } from "../discovery/model-index.js";
import { functions } from "../query/expressions/index.js";
import { forms, paymentMethods, renewalStatuses } from "../query/request.js";
import { MAX_DIMENSIONS, MAX_GROUPS } from "../../catalog/datasets/receivables.js";

const message = "Consulta indisponível.";
const refusal: QueryOutputs = {
  forInterface: { status: "invalid", message },
  forModel: { code: "invalid", message },
};

function scalarMonth(input: JsonValue, request: ReturnType<typeof validateFacts>): JsonValue {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    !request?.period ||
    !singleNumber(request)
  )
    return input;
  const period = calendarMonths(request.period);
  if (period.from !== period.to || period.from.length !== "YYYY-MM".length) return input;
  const result = { ...input, period, groupBy: [] };
  Reflect.deleteProperty(result, "sort");
  return result;
}

function singleNumber(request: NonNullable<ReturnType<typeof validateFacts>>): boolean {
  return (
    request.form === "number" &&
    request.groupBy.length === 1 &&
    request.groupBy[0] === "mes" &&
    !request.expressions &&
    request.measures.length === 1
  );
}

export async function executeChatDataset(
  plan: {
    access: StaffUser;
    onStructural?: (issue: ReturnType<typeof rejection>, retryMessage: string) => void;
    read: ((input: JsonValue, onAggregate?: OnAggregate) => Promise<CatalogResult>) | undefined;
  },
  call: {
    periodIssue?: "semester_not_found" | "no_closed_months";
    input: JsonValue;
    calls: ReadAudit[];
    simulate: boolean;
    onAggregate?: OnAggregate;
  },
): Promise<QueryOutputs> {
  const request = validateFacts({ staffUser: plan.access, client: "chat" }, call.input);
  const input = scalarMonth(call.input, request);
  const record = startAudit(input);
  call.calls.push(record);
  if (!request) return refuse(plan, call);
  record.outcome = "error";
  if (!plan.read || call.simulate) return refusal;
  try {
    const result = await plan.read(input, call.onAggregate);
    if (result.status === "ok") {
      record.input.rowCount = result.rows.length;
      record.outcome = "ok";
      return { forInterface: result, forModel: result.model };
    }
    if (result.status !== "error") record.outcome = "denied";
    if (result.status === "invalid" && result.code) {
      const issue = rejection(result.code);
      return { forInterface: issue, forModel: { code: issue.code, message: issue.message } };
    }
  } catch {
    // Keep the same external refusal even when storage fails.
  }
  return refusal;
}

function refuse(
  plan: Parameters<typeof executeChatDataset>[0],
  { input, periodIssue }: Parameters<typeof executeChatDataset>[1],
): QueryOutputs {
  const { retryMessage, ...original } = explain(plan.access, input);
  const issue =
    original.code === "invalid_period" && periodIssue ? rejection(periodIssue) : original;
  if (
    [
      "group_limit",
      "unknown_axis",
      "invalid_period",
      "measure_needs_axis",
      "invalid_measure",
    ].includes(issue.code) &&
    canReformulate(plan.access, input)
  ) {
    plan.onStructural?.(issue, retryMessage ?? issue.message);
  }
  return { forInterface: issue, forModel: { code: issue.code, message: issue.message } };
}

const text = { type: "string" } as const;
const choices = (values: readonly string[]): { type: "string"; enum: string[] } => ({
  ...text,
  enum: [...new Set(values)],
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
// The provider sees only fields in the model listing. The catalog validates each key separately.
function fixedRequest(items: readonly CatalogEntry[]): ReturnType<typeof closed> {
  const axes = new Set(items.flatMap((item) => item.dimensions.map((field) => field.name)));
  const columns = new Set(items.flatMap((item) => item.columns.map((field) => field.name)));
  const fields = items.flatMap((item) => item.filters);
  const filters = Object.fromEntries(
    [...new Set(fields.map((field) => field.name))].map((name) => {
      const matches = fields.filter((field) => field.name === name);
      return [
        name,
        matches.some((field) => field.values === null)
          ? text
          : choices(matches.flatMap((field) => field.values ?? [])),
      ];
    }),
  );
  return closed({
    key: choices(items.map((item) => item.key)),
    input: closed(
      {
        period: { anyOf: [closed({ semester: text }), closed({ from: text, to: text }), text] },
        groupBy: { type: "array", items: choices([...axes]) },
        filters: closed(filters, []),
        sort: closed(
          { column: choices([...columns, ...axes]), direction: choices(["asc", "desc"]) },
          ["column"],
        ),
        limit: { type: "integer", minimum: 1, maximum: MAX_ROW_LIMIT },
      },
      [],
    ),
  });
}
const relationship = {
  type: "boolean",
  description:
    "Use true com form scatter apenas quando a pergunta pedir uma relação entre duas medidas.",
};
const billingFilters = [
  closed({
    column: choices(["tipo_cobranca"]),
    operator: choices(["eq"]),
    value: choices(["MATERIAL"]),
  }),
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
];

const period = {
  anyOf: [
    closed({ from: text, to: text }),
    closed(
      {
        semester: { ...text, pattern: "^(atual|último|[0-9]{4}[.][12])$" },
        closedMonths: { type: "boolean" },
      },
      ["semester"],
    ),
  ],
};
const methodFilter = closed({
  column: choices(["metodo"]),
  operator: choices(["eq"]),
  value: choices(paymentMethods),
});
const renewalFilter = closed({
  column: choices(["situacao_rematricula"]),
  operator: choices(["eq"]),
  value: choices(renewalStatuses),
});
// Reuse the allowlists across grouping, sorting and expression operands within the provider budget.
const axis = { $ref: "#/$defs/axis" };
const metric = { $ref: "#/$defs/metric" };
const node = { $ref: "#/$defs/node" };
const sort = closed({
  column: { anyOf: [axis, metric] },
  direction: choices(["asc", "desc"]),
});
export function chatSchema(
  access: StaffUser | undefined,
  { items, compact }: { items: readonly CatalogEntry[]; compact: boolean | undefined },
): Parameters<typeof import("ai").jsonSchema>[0] {
  const fixed = fixedRequest(access ? fixedItems(items) : items);
  if (!access) return closed({ pedido: fixed });
  const { fields, sources, axes } = available(access);
  const metrics = fields.map((metric) => metric.name);
  const names: string[] = axes.map((axis) => axis.name);
  names.push(...pathsFor(names));
  const input = closed(
    {
      facts: { type: "array", items: choices(sources.map((source) => source.name)) },
      measures: {
        type: "array",
        minItems: 1,
        items: metric,
        description: "Alunos ativos: aluno.total. Só com vínculo vigente: matricula.ativos.",
      },
      groupBy: {
        type: "array",
        description:
          "[] para total do período, mesmo com várias medidas. mes só para série mensal.",
        maxItems: MAX_DIMENSIONS,
        items: axis,
      },
      expressions: { type: "array", maxItems: 16, items: closed({ as: text, expr: node }) },
      form: choices(forms),
      relationship,
      period,
      sort,
      limit: { type: "integer", minimum: 1, maximum: MAX_GROUPS },
      ...(sources.length > 0
        ? {
            filters: {
              type: "array",
              maxItems: 2,
              items: compact
                ? compactFilter(sources)
                : {
                    anyOf: [
                      ...pendingFilters(access),
                      ...(sources.some((entry) => entry.name === "rematricula")
                        ? [renewalFilter]
                        : []),
                      ...(sources.some((entry) => entry.name === "pagamento")
                        ? [methodFilter]
                        : []),
                      ...(sources.some((entry) => entry.name === "parcela") ? billingFilters : []),
                    ],
                  },
            },
          }
        : {}),
    },
    ["measures", "groupBy"],
  );
  return {
    ...closed({ pedido: { anyOf: [closed({ key: choices(["fatos"]), input }), fixed] } }),
    $defs: {
      axis: choices(names),
      metric: choices(metrics),
      node: {
        anyOf: [
          metric,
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

function pendingFilters(access: StaffUser): ReturnType<typeof closed>[] {
  return [
    closed({
      column: choices(["grupo"]),
      operator: choices(["eq"]),
      value: choices(
        permittedQueues({ ...access, client: "chat" }).map((key) => pendingLabels[key]),
      ),
    }),
    closed({
      column: choices(["idade_faixa"]),
      operator: choices(["eq"]),
      value: choices(["0–7", "8–30", "31–90", "91+", "Sem data"]),
    }),
    closed({
      column: choices(["urgencia"]),
      operator: choices(["eq"]),
      value: choices(["Crítica", "Atenção", "Informativa", "Tranquila"]),
    }),
    closed({
      column: choices(["vencimento_mes"]),
      operator: choices(["eq"]),
      value: text,
    }),
    closed({
      column: choices(["dias_abertos"]),
      operator: choices(["gt"]),
      value: { type: "integer", minimum: 0 },
    }),
  ];
}

function compactFilter(
  sources: ReturnType<typeof available>["sources"],
): ReturnType<typeof closed> {
  return closed({
    column: choices([
      "grupo",
      "idade_faixa",
      "urgencia",
      "vencimento_mes",
      "dias_abertos",
      ...sources.flatMap(({ name }) => {
        if (name === "parcela") return ["tipo_cobranca", "situacao", "pagador"];
        if (name === "pagamento") return ["metodo"];
        return name === "rematricula" ? ["situacao_rematricula"] : [];
      }),
    ]),
    operator: choices(["eq", "gt"]),
    value: { anyOf: [text, { type: "number" }] },
  });
}
