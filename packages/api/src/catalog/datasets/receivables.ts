import type { Capability } from "@lazuli/auth/capabilities";
import { monthRange, z } from "@lazuli/validators";

type Column = {
  label: string;
  type: "money" | "number" | "category" | "text" | "date";
  requires: Capability;
  privacy: "controlled" | "identifiesPerson" | "free-text";
};
export type DatasetDefinition = {
  dataset: string;
  grain: string;
  time: string;
  dimensions: Record<string, Column>;
  measures: Record<string, Column & { humanDescription: string }>;
  filters: z.ZodTypeAny;
};
const contracts = "contracts-receivables";
const totals = "revenue-totals";
const statusFilter = z
  .object({
    column: z.literal("situacao"),
    operator: z.literal("eq"),
    value: z.enum(["OVERDUE", "PAID", "UPCOMING", "DUE_THIS_MONTH"]),
  })
  .strict();
const payerFilter = z
  .object({ column: z.literal("pagador"), operator: z.literal("eq"), value: z.string().uuid() })
  .strict();
export const receivables = {
  dataset: "recebiveis",
  grain: "Parcela não dispensada de pedido ativo",
  time: "vencimento",
  dimensions: {
    mes: { label: "Mês de vencimento", type: "date", requires: contracts, privacy: "controlled" },
    turma: {
      label: "Turma no vencimento",
      type: "category",
      requires: totals,
      privacy: "controlled",
    },
    ano: {
      label: "Ano de vencimento",
      type: "category",
      requires: contracts,
      privacy: "controlled",
    },
    tipo_cobranca: {
      label: "Tipo de cobrança",
      type: "category",
      requires: contracts,
      privacy: "controlled",
    },
    situacao: { label: "Situação", type: "category", requires: contracts, privacy: "controlled" },
    pagador: { label: "Pagador", type: "text", requires: contracts, privacy: "identifiesPerson" },
  },
  measures: {
    ticket: {
      humanDescription:
        "É o valor médio previsto por pagador no mês. A conta divide o total previsto pelo número de pagadores, contando cada pessoa uma vez.",
      label: "Ticket médio mensal por pagador",
      type: "money",
      requires: totals,
      privacy: "controlled",
    },
    saldo: {
      humanDescription:
        "É o que ainda falta receber das parcelas do período. Pagamentos posteriores também reduzem o saldo, que nunca fica negativo por parcela.",
      label: "Saldo cobrável",
      type: "money",
      requires: contracts,
      privacy: "controlled",
    },
    parcelas: {
      humanDescription:
        "É a quantidade de parcelas pelo vencimento. Pedidos cancelados e parcelas dispensadas ficam de fora.",
      label: "Parcelas",
      type: "number",
      requires: contracts,
      privacy: "controlled",
    },
    previsto: {
      humanDescription:
        "É o que está previsto para entrar no período, já com os descontos aplicáveis. Vale a data de vencimento, mesmo nas férias, e não a de pagamento. Pedidos cancelados e parcelas dispensadas ficam de fora.",
      label: "Previsto com descontos",
      type: "money",
      requires: totals,
      privacy: "controlled",
    },
    pagadores: {
      humanDescription:
        "São os pagadores das parcelas do período. Cada um conta uma vez, mesmo com várias parcelas.",
      label: "Pagadores distintos",
      type: "number",
      requires: totals,
      privacy: "controlled",
    },
  },
  filters: z.discriminatedUnion("column", [statusFilter, payerFilter]),
} as const satisfies DatasetDefinition;

function keys<T extends string>(columns: Record<T, Column>): z.ZodEnum<[T, ...T[]]> {
  const names = Object.keys(columns) as [T, ...T[]];
  return z.enum(names);
}
const dimensions = keys(receivables.dimensions);
const measures = keys(receivables.measures);
const MAX_FILTERS = 2;
export const MAX_DIMENSIONS = 6;
export const MAX_GROUPS = 500;
const unique = (values: string[]): boolean => new Set(values).size === values.length;
export const requestSchema = z
  .object({
    dataset: z.literal(receivables.dataset),
    groupBy: z.array(dimensions).max(MAX_DIMENSIONS).refine(unique),
    measures: z.array(measures).min(1).max(measures.options.length).refine(unique),
    filters: z
      .array(receivables.filters)
      .max(MAX_FILTERS)
      .refine((filters) => unique(filters.map((filter) => filter.column)))
      .default([]),
    period: monthRange.optional(),
    sort: z
      .object({ column: z.union([dimensions, measures]), direction: z.enum(["asc", "desc"]) })
      .strict()
      .optional(),
    limit: z.number().int().min(1).max(MAX_GROUPS).default(MAX_GROUPS),
  })
  .strict();
export type DatasetRequest = z.output<typeof requestSchema>;
