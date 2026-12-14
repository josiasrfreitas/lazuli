import { Prisma, type TransactionClient } from "@lazuli/db";
import { z } from "zod/v4";
import { MODEL_MIN_GROUP_SIZE, MODEL_ROW_LIMIT } from "../../../src/catalog/shape.js";

import { fields, dimensions } from "./registry.js";
const { sql, raw, join } = Prisma;
const aggregate = z.strictObject({
  fn: z.enum(["sum", "count", "count_distinct", "avg", "min", "max", "median", "stddev"]),
  field: z.enum(Object.keys(fields) as (keyof typeof fields)[]),
});
const percentile = aggregate.extend({
  fn: z.literal("percentile"),
  quantile: z.number().min(0).max(1),
});
const expression = z.union([
  aggregate,
  percentile,
  z.strictObject({
    fn: z.enum(["div", "mul", "add", "sub"]),
    get left(): typeof expression {
      return expression;
    },
    get right(): typeof expression {
      return expression;
    },
  }),
  z.strictObject({
    fn: z.enum(["log", "pct_change", "share", "moving_avg"]),
    get arg(): typeof expression {
      return expression;
    },
  }),
]);
const request = z.strictObject({
  dimension: z.enum(Object.keys(dimensions) as (keyof typeof dimensions)[]),
  expressions: z.array(expression).min(1).max(4),
  period: z.strictObject({ from: z.iso.date(), to: z.iso.date() }).optional(),
  overdue: z.boolean().optional(),
  below: z.number().min(0).max(1).optional(),
});
export const toolSchema = z.toJSONSchema(request);
type Request = z.infer<typeof request>;
type Expr = z.infer<typeof expression>;
type Result = { value: Prisma.Sql; formula: string; unit: string; window: boolean };
type Sources = { parcela: Prisma.Sql[]; chamada: Prisma.Sql[] };
function refuse(): never {
  throw new Error("Expressão incompatível");
}
const labels = {
  sum: "soma",
  count: "contagem",
  count_distinct: "distintos",
  avg: "média",
  min: "mínimo",
  max: "máximo",
  median: "mediana",
  percentile: "percentil",
  stddev: "desvio padrão amostral",
};
function aggregateSql(node: Extract<Expr, { field: string }>, arg: Prisma.Sql): Prisma.Sql {
  const { fn } = node;
  if (fn === "percentile" || fn === "median")
    return sql`percentile_cont(${"quantile" in node ? node.quantile : 0.5}::float8) within group(order by ${arg})`;
  return fn === "count_distinct" ? sql`count(distinct ${arg})` : sql`${raw(fn)}(${arg})`;
}
function leaf(node: Extract<Expr, { field: string }>, sources: Sources): Result {
  const { fn, field } = node;
  const { column, unit: base } = fields[field];
  const fact = field.startsWith("parcela.") ? "parcela" : "chamada";
  if ((base === "pessoas" && fn !== "count_distinct") || (base === "razão" && fn === "sum"))
    return refuse();
  const unit =
    fn === "count" || (fn === "count_distinct" && base !== "pessoas") ? "registros" : base;
  const arg = raw(column);
  const value = aggregateSql(node, arg);
  const alias = raw(fact + String(sources[fact].length));
  sources[fact].push(sql`${value}::float8 as ${alias}`);
  return {
    value: alias,
    formula: `${labels[fn]}${fn === "percentile" ? " " + String(node.quantile * 100) : ""}(${field})`,
    unit,
    window: false,
  };
}
function combine(fn: "div" | "mul" | "add" | "sub", [lhs, rhs]: [Result, Result]): string {
  let unit = lhs.unit;
  if (fn === "div") {
    if (lhs.unit === rhs.unit) unit = "razão";
    else if (rhs.unit !== "razão") {
      if (lhs.unit !== "centavos" || rhs.unit !== "pessoas") return refuse();
      unit = "centavos/pessoa";
    }
  } else if (fn === "mul") {
    if (lhs.unit === "razão") unit = rhs.unit;
    else if (rhs.unit !== "razão") return refuse();
  } else if (lhs.unit !== rhs.unit) return refuse();
  return unit;
}
function binary(fn: "div" | "mul" | "add" | "sub", [lhs, rhs]: [Result, Result]): Result {
  const op = { div: "/", mul: "×", add: "+", sub: "−" }[fn];
  const unit = combine(fn, [lhs, rhs]);
  const value =
    fn === "div"
      ? sql`(${lhs.value}/nullif(${rhs.value},0))`
      : sql`(${lhs.value}${raw({ mul: "*", add: "+", sub: "-" }[fn])}${rhs.value})`;
  return {
    value,
    formula: `(${lhs.formula} ${op} ${rhs.formula})`,
    unit,
    window: lhs.window || rhs.window,
  };
}
function compile(
  node: Expr,
  { sources, dimension, depth = 0 }: { sources: Sources; dimension: string; depth?: number },
): Result {
  if (depth > 5) return refuse();
  if ("field" in node) return leaf(node, sources);
  const child = (expr: Expr): Result => compile(expr, { sources, dimension, depth: depth + 1 });
  if ("left" in node) return binary(node.fn, [child(node.left), child(node.right)]);
  return unary(node.fn, { lhs: child(node.arg), dimension, arg: node.arg });
}
function unary(
  fn: string,
  { lhs, dimension, arg }: { lhs: Result; dimension: string; arg: Expr },
): Result {
  const { value: valueSql, formula: formulaText } = lhs;
  if (fn === "log") {
    if (lhs.unit !== "razão") return refuse();
    return {
      ...lhs,
      value: sql`ln(case when ${valueSql}>0 then ${valueSql} end)`,
      formula: `ln(${formulaText})`,
    };
  }
  if (lhs.window) return refuse();
  if (fn === "share") {
    if (!("field" in arg && arg.fn === "sum")) return refuse();
    return {
      value: sql`${valueSql}/nullif(sum(${valueSql}) over(),0)`,
      formula: `${formulaText} / total geral`,
      unit: "razão",
      window: true,
    };
  }
  if (dimension !== "mes") return refuse();
  if (fn === "moving_avg")
    return {
      ...lhs,
      value: sql`avg(${valueSql}) over(order by chave range between interval '2 months' preceding and current row)`,
      formula: `média de ${formulaText} nos 3 meses (observados)`,
      window: true,
    };
  return {
    value: sql`case when lag(chave) over(order by chave)=chave-interval '1 month' then (${valueSql}/nullif(lag(${valueSql}) over(order by chave),0)-1)*100 end`,
    formula: `100 × (${formulaText} / mês anterior − 1)`,
    unit: "%",
    window: true,
  };
}
function source(
  name: keyof Sources,
  { columns, input, today }: { columns: Prisma.Sql[]; input: Request; today: string },
): Prisma.Sql {
  const finance = name === "parcela";
  const key = input.dimension === "total" ? sql`'total'::text` : raw(input.dimension);
  const where = [finance ? sql`not dispensada` : sql`valida and dia<=${today}::date`];
  if (input.dimension !== "total" && input.dimension !== "mes") where.push(sql`${key} is not null`);
  if (input.period)
    where.push(sql`dia between ${input.period.from}::date and ${input.period.to}::date`);
  if (finance && input.overdue) where.push(sql`dia<${today}::date and previsto>pago`);
  const population = finance
    ? sql`least(count(distinct pagador),count(distinct aluno))`
    : sql`count(distinct aluno)`;
  const table = finance ? sql`"FatoParcela"` : sql`"FatoChamada"`;
  return sql`(select ${key} chave,${population} as ${raw(name + "n")},${join(columns)} from ${table} where ${join(where, " and ")} group by 1) ${raw(name)}`;
}
export type LocalRow = { key: string | null; values: (number | null)[]; safe: boolean };
function threshold(input: Request, computed: Result[]): Prisma.Sql {
  if (input.below === undefined) return Prisma.empty;
  const index = input.expressions.findIndex(
    (expr) => "field" in expr && expr.fn === "avg" && expr.field === "chamada.frequencia",
  );
  if (input.dimension !== "aluno" || !input.overdue || index === -1) return refuse();
  return sql`where parcelan>0 and chamadan>0 and ${computed[index]!.value}<${input.below}`;
}
export async function evaluate(
  tx: TransactionClient,
  { rawInput, today }: { rawInput: object; today: string },
): Promise<{
  rows: LocalRow[];
  formulas: string[];
  model: { group: string | null; values: (number | null)[] }[];
}> {
  const input = request.parse(rawInput);
  if (input.period && input.period.from > input.period.to) return refuse();
  const sources: Sources = { parcela: [], chamada: [] };
  const computed = input.expressions.map((expr) =>
    compile(expr, { sources, dimension: input.dimension }),
  );
  const facts = (["parcela", "chamada"] as const).filter((factName) => sources[factName].length);
  if (
    (sources.parcela.length > 0 && input.dimension === "faixa") ||
    (input.overdue && sources.parcela.length === 0)
  )
    return refuse();
  const tables = facts.map((factName) =>
    source(factName, { columns: sources[factName], input, today }),
  );
  const checks = facts.map(
    (factName) => sql`coalesce(${raw(factName + "n")},0)>=${MODEL_MIN_GROUP_SIZE}`,
  );
  const filter = threshold(input, computed);
  const rows = await tx.$queryRaw<LocalRow[]>(
    sql`select chave::text as key,array[${join(computed.map((computedValue) => computedValue.value))}]::float8[] as values, ${join(checks, " and ")} as safe from ${join(tables, " full join ")} ${tables.length === 2 ? sql`using(chave)` : Prisma.empty} ${filter} order by chave`,
  );
  const formulas = computed.map(
    (computedValue) => `${computedValue.formula} [${computedValue.unit}]`,
  );
  return { rows, formulas, model: project({ input, computed }, rows) };
}
function project(
  { input, computed }: { input: Request; computed: Result[] },
  rows: LocalRow[],
): { group: string | null; values: (number | null)[] }[] {
  const privateKey = input.dimension === "aluno" || input.dimension === "pagador";
  const suppress =
    privateKey ||
    rows.length > MODEL_ROW_LIMIT ||
    (computed.some((computedValue) => computedValue.window) && rows.some((row) => !row.safe));
  const model = suppress
    ? []
    : rows
        .filter((row) => row.safe)
        .map(({ key, values }, index) => ({
          group:
            input.dimension === "turma" || input.dimension === "estagio"
              ? `grupo ${index + 1}`
              : key,
          values,
        }));
  return model;
}
