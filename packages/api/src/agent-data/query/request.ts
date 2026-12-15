import { resolveAxis, pathNames } from "../semantic/relationships.js";
import { monthRange, z } from "@lazuli/validators";
import { MAX_DIMENSIONS, MAX_GROUPS, receivables } from "../../catalog/datasets/receivables.js";
import { dimensions } from "../semantic/dimensions.js";
import { facts, measures } from "../semantic/facts/index.js";
import { expressions } from "./expressions/index.js";

function names<Name extends string>(
  items: readonly { name: Name }[],
): z.ZodEnum<[Name, ...Name[]]> {
  return z.enum(items.map((item) => item.name) as [Name, ...Name[]]);
}
const dimension = z.union([names(dimensions), z.enum(pathNames), z.literal("origem")]);
// The initial chat tool calls tipo_cobranca "origem". Keep the requested output key.
export function canonical(key: z.output<typeof dimension>): (typeof dimensions)[number]["name"] {
  if (key === "origem") return "tipo_cobranca";
  return resolveAxis(key);
}
export const forms = [
  "number",
  "bars",
  "grouped",
  "stacked",
  "line",
  "multiples",
  "table",
  "pivot",
  "scatter",
  "histogram",
  "funnel",
  "cohort",
] as const;
const measure = names(measures);
const unique = (items: string[]): boolean => new Set(items).size === items.length;
export const maxFilters = 6;
const term = z.union([z.string().trim().min(1).max(180), z.number().finite()]);
const axisFilter = z.union([
  z.strictObject({ column: dimension, operator: z.enum(["eq", "has"]), value: term }),
  z.strictObject({
    column: dimension,
    operator: z.enum(["in", "not_in"]),
    value: z.array(term).min(1).max(50),
  }),
  z.strictObject({
    column: dimension,
    operator: z.literal("between"),
    value: z.tuple([term, term]),
  }),
]);
export type AxisFilter = z.output<typeof axisFilter>;
export const renewalStatuses = ["Confirmou", "Não continua", "Pendente"] as const;
const pendingFilter = z.union([
  z
    .object({ column: z.literal("grupo"), operator: z.literal("eq"), value: z.string().min(1) })
    .strict(),
  z
    .object({
      column: z.literal("urgencia"),
      operator: z.literal("eq"),
      value: z.enum(["Crítica", "Atenção", "Informativa", "Tranquila"]),
    })
    .strict(),
  z
    .object({
      column: z.literal("idade_faixa"),
      operator: z.literal("eq"),
      value: z.enum(["0–7", "8–30", "31–90", "91+", "Sem data"]),
    })
    .strict(),
  z
    .object({
      column: z.literal("dias_abertos"),
      operator: z.literal("gt"),
      value: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      column: z.literal("vencimento_mes"),
      operator: z.literal("eq"),
      value: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/u),
    })
    .strict(),
]);
export const paymentMethods = [
  "Pix",
  "Dinheiro",
  "Débito",
  "Crédito recorrente",
  "Transferência",
  "Cartão",
  "Cheque",
  "Boleto",
  "Outro",
  "Crédito",
] as const;
const schoolDays = z
  .object({ from: z.string().date(), to: z.string().date() })
  .strict()
  .refine(
    ({ from, to }) =>
      from <= to &&
      monthRange.safeParse({
        from: from.slice(0, "AAAA-MM".length),
        to: to.slice(0, "AAAA-MM".length),
      }).success,
  );
export const factPeriod = z.union([monthRange, schoolDays]);
const legacyFilter = z.union([
  receivables.filters,
  pendingFilter,
  z.strictObject({
    column: z.literal("situacao_rematricula"),
    operator: z.literal("eq"),
    value: z.enum(renewalStatuses),
  }),
  z
    .object({
      column: z.literal("metodo"),
      operator: z.literal("eq"),
      value: z.enum(paymentMethods),
    })
    .strict(),
  z
    .object({
      column: z.literal("tipo_cobranca"),
      operator: z.literal("eq"),
      value: z.literal("MATERIAL"),
    })
    .strict(),
]);
export const schema = z
  .object({
    facts: z.array(names(facts)).min(1).max(facts.length).refine(unique).optional(),
    expressions: expressions.optional(),
    form: z.enum(forms).optional(),
    relationship: z.boolean().optional(),
    dataset: z.literal(receivables.dataset),
    measures: z.array(measure).min(1).max(measures.length).refine(unique),
    groupBy: z
      .array(dimension)
      .max(MAX_DIMENSIONS)
      .refine((keys) => unique(keys.map((key) => canonical(key)))),
    period: factPeriod.optional(),
    filters: z
      .array(
        z.union([legacyFilter, axisFilter.transform((axis) => ({ column: axis.column, axis }))]),
      )
      .max(maxFilters)
      .refine((items) => unique(items.map((item) => item.column)))
      .default([]),
    sort: z
      .object({ column: z.union([measure, dimension]), direction: z.enum(["asc", "desc"]) })
      .strict()
      .optional(),
    limit: z.number().int().min(1).max(MAX_GROUPS).default(MAX_GROUPS),
  })
  .strict()
  .transform(({ filters, ...rest }) => {
    const axisFilters: AxisFilter[] = [];
    const legacy: z.output<typeof legacyFilter>[] = [];
    for (const item of filters) {
      if ("axis" in item) axisFilters.push(item.axis);
      else legacy.push(item);
    }
    return { ...rest, filters: legacy, ...(axisFilters.length ? { axisFilters } : {}) };
  });
export type FactRequest = z.output<typeof schema>;
