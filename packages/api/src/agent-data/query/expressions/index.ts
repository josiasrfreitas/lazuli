import { sql } from "kysely";
import { z } from "@lazuli/validators";

export const aggregates = [
  "sum",
  "count",
  "count_distinct",
  "avg",
  "median",
  "min",
  "max",
] as const;
export const functions = [...aggregates, "share", "pct_change", "div"] as const;
type Aggregate = (typeof aggregates)[number];
type Unit = "money" | "people" | "lessons" | "count" | "ratio";
type ResultUnit = Unit | "money_per_person" | "scalar";
type Field = { name: string; label?: string };
type Measure = Field & {
  unit: Unit;
  aggregation: Exclude<Aggregate, "median" | "min" | "max"> | "ratio";
};
type Dimension = Field & { partitionKey?: string; kind: "time" | "category" | "entity" };
export type ExpressionFact = {
  resolve?: (name: string, fn: Aggregate | "ratio") => Fragment | undefined;
  measures: readonly Measure[];
  dimensions: readonly Dimension[];
};
export type Node =
  | string
  | number
  | { fn: Aggregate; args: [string] }
  | { fn: "div"; args: [Node, Node] }
  | { fn: "share" | "pct_change"; args: [Node] };
export type ExpressionRequest = {
  groupBy: readonly string[];
  expressions: readonly { as: string; expr: Node }[];
};

type Fragment = ReturnType<typeof sql>;
type Value = { fragment: Fragment; formula: string; unit: ResultUnit; windowed: boolean };
const refused = { status: "invalid", message: "Consulta indisponível." } as const;
function label(field: Field): string {
  return (
    field.label ??
    field.name.split(".").at(-1)?.replaceAll("_", " ").replace(/^mes$/u, "mês") ??
    field.name
  );
}
const MAX_DIMENSIONS = 6;
const MAX_DEPTH = 6;
const MAX_COLUMNS = 16;
const PRECISION = 6;
const leaf = z.union([z.string(), z.number().finite()]);
function tree(depth: number): z.ZodType<Node> {
  if (depth === 0) return leaf;
  const child = tree(depth - 1);
  return z.union([
    leaf,
    z.discriminatedUnion("fn", [
      z
        .object({
          fn: z.enum(aggregates),
          args: z.tuple([z.string()]),
        })
        .strict(),
      z.object({ fn: z.enum(["share", "pct_change"]), args: z.tuple([child]) }).strict(),
      z.object({ fn: z.literal("div"), args: z.tuple([child, child]) }).strict(),
    ]),
  ]);
}
export const expressions = z
  .array(
    z.object({ as: z.string().regex(/^[a-z][a-z0-9_]{0,62}$/u), expr: tree(MAX_DEPTH) }).strict(),
  )
  .min(1)
  .max(MAX_COLUMNS);
const request = z.object({ groupBy: z.array(z.string()).max(MAX_DIMENSIONS), expressions });
type Context = { fact: ExpressionFact; dimensions: Dimension[] };
type Column = { as: string; unit: ResultUnit; formula: string; fragment: Fragment };
type Result =
  | typeof refused
  | { status: "ok"; columns: Column[]; groupBy: Fragment[]; orderBy: Fragment[] };
function quotient(left: ResultUnit, right: ResultUnit): ResultUnit | undefined {
  if (right === "scalar") return left;
  if (left === right) return "ratio";
  if (left === "money" && right === "people") return "money_per_person";
  return undefined;
}

export function aggregation({ fn, column }: { fn: Aggregate | "ratio"; column: Fragment }): {
  fragment: Fragment;
  title: string;
} {
  switch (fn) {
    case "sum": {
      return { fragment: sql`sum(${column})`, title: "soma de" };
    }
    case "count": {
      return { fragment: sql`count(${column})`, title: "contagem de" };
    }
    case "count_distinct": {
      return { fragment: sql`count(distinct ${column})`, title: "contagem distinta de" };
    }
    case "avg": {
      return { fragment: sql`avg(${column})`, title: "média de" };
    }
    case "median": {
      return {
        fragment: sql`percentile_cont(0.5) within group (order by ${column})`,
        title: "mediana de",
      };
    }
    case "min": {
      return { fragment: sql`min(${column})`, title: "mínimo de" };
    }
    case "max": {
      return { fragment: sql`max(${column})`, title: "máximo de" };
    }
    case "ratio": {
      // Already calculated at the target grain. No weights are available for rollups.
      return { fragment: sql`(case when count(*) = 1 then max(${column}) end)`, title: "razão de" };
    }
  }
}
function countsOccurrences(measure: Measure): boolean {
  return measure.aggregation === "count_distinct" || measure.unit === "people";
}

function aggregateUnit(measure: Measure, fn: Aggregate | "ratio"): Unit | undefined {
  const identity = measure.aggregation === "count_distinct" || measure.aggregation === "count";
  if (fn === "count") return identity && !countsOccurrences(measure) ? measure.unit : "count";
  if (fn === "count_distinct") return identity ? measure.unit : "count";
  if (identity) return undefined;
  if (fn === "sum" && measure.unit === "ratio") return undefined;
  return measure.unit;
}

function aggregateLabel(
  measure: Measure,
  { fn, title }: { fn: Aggregate | "ratio"; title: string },
): string {
  if (fn === "count" && countsOccurrences(measure))
    return `ocorrências de ${label({ name: measure.name })}`;
  return fn === measure.aggregation ? label(measure) : `${title} ${label(measure)}`;
}
function aggregate(
  { fact }: Context,
  { name, explicit }: { name: string; explicit?: Aggregate },
): Value | undefined {
  const measure = fact.measures.find((field) => field.name === name);
  if (!measure) return undefined;
  const fn = explicit ?? measure.aggregation;
  const unit = aggregateUnit(measure, fn);
  if (!unit) return undefined;
  const { fragment, title } = aggregation({ fn, column: sql.id(measure.name) });
  const resolved = fact.resolve?.(name, fn);
  if (fact.resolve && !resolved) return undefined;
  return {
    fragment: resolved ?? (unit === "money" ? sql`(${fragment}::numeric / 100)` : fragment),
    unit,
    windowed: false,
    formula: aggregateLabel(measure, { fn, title }),
  };
}
function partitionBy(dimensions: Dimension[]): Fragment {
  const keys = dimensions.map((field) => sql.id(field.partitionKey ?? field.name));
  return keys.length > 0 ? sql`partition by ${sql.join(keys)}` : sql``;
}

const list = new Intl.ListFormat("pt-BR");
function describe(dimensions: Dimension[]): string {
  return list.format(dimensions.map((field) => label(field)));
}

// The final groupBy field varies within each combination of the preceding fields.
function share(dimensions: Dimension[], value: Value): Value {
  const axis = dimensions.at(-1);
  const fixed = dimensions.slice(0, -1);
  const scope =
    fixed.length > 0 ? `no total de cada grupo de ${describe(fixed)}` : "no total geral";
  const by = axis ? ` por ${label(axis)}` : "";
  const total = sql`sum(${value.fragment}) over (${partitionBy(fixed)})`;
  return {
    unit: "ratio",
    windowed: true,
    formula: `participação de ${value.formula}${by} ${scope}`,
    fragment: sql`(${value.fragment}::numeric / nullif(${total}, 0))`,
  };
}

// Semantic keys are YYYY-MM or YYYY. ISO dates at the period start also work.
function calendar(
  time: Dimension,
): { period: Fragment; step: Fragment; label: string } | undefined {
  const key = sql.id(time.name);
  if (time.name === "semestre_alvo" || time.name === "campanha")
    return { period: sql`"semester_number"::int`, step: sql`1`, label: "semestre" };
  if (time.name === "mes")
    return {
      period: sql`to_date(left(${key}::text, 7), 'YYYY-MM')`,
      step: sql`interval '1 month'`,
      label: "mês",
    };
  if (time.name === "ano")
    return {
      period: sql`to_date(left(${key}::text, 4), 'YYYY')`,
      step: sql`interval '1 year'`,
      label: "ano",
    };
  return undefined;
}

function windowValue(
  { dimensions }: Context,
  { fn, value }: { fn: "share" | "pct_change"; value: Value },
): Value | undefined {
  if (value.windowed || value.unit === "scalar") return undefined;
  const amount = value.fragment;
  if (fn === "share") return value.unit === "ratio" ? undefined : share(dimensions, value);
  const times = dimensions.filter((field) => field.kind === "time");
  const time = times[0];
  if (!time || times.length !== 1) return undefined;
  const grain = calendar(time);
  if (!grain) return undefined;
  const partition = partitionBy(dimensions.filter((field) => field !== time));
  const over = sql`over (${partition} order by ${time.name === "semestre_alvo" || time.name === "campanha" ? grain.period : sql.id(time.name)} asc)`;
  return {
    unit: "ratio",
    windowed: true,
    formula: `variação percentual de ${value.formula} em relação ao ${grain.label} anterior`,
    fragment: sql`(case when lag(${grain.period}) ${over} = ${grain.period} - ${grain.step} then ${amount}::numeric / nullif(lag(${amount}) ${over}, 0) - 1 end)`,
  };
}

function divide({ left, right }: { left: Value; right: Value }): Value | undefined {
  const unit = quotient(left.unit, right.unit);
  if (!unit) return undefined;
  const denominator = right.formula.includes("÷") ? `(${right.formula})` : right.formula;
  return {
    fragment: sql`(${left.fragment}::numeric / nullif(${right.fragment}, 0))`,
    formula: `${left.formula} ÷ ${denominator}`,
    unit,
    windowed: left.windowed || right.windowed,
  };
}

function visit(context: Context, node: Node): Value | undefined {
  if (typeof node === "string") return aggregate(context, { name: node });
  if (typeof node === "number")
    return {
      fragment: sql`${node}::numeric`,
      unit: "scalar",
      windowed: false,
      formula: String(node).replace(".", ","),
    };
  const { fn, args } = node;
  if (fn !== "div" && fn !== "pct_change" && fn !== "share")
    return typeof args[0] === "string"
      ? aggregate(context, { name: args[0], explicit: fn })
      : undefined;
  const left = visit(context, args[0]);
  if (!left) return undefined;
  if (fn !== "div") return windowValue(context, { fn, value: left });
  const right = visit(context, args[1]);
  return right ? divide({ left, right }) : undefined;
}
function groupingSuffix(node: Node, dimensions: Dimension[]): string {
  if (typeof node === "object" && node.fn === "share") return "";
  return dimensions.length > 0 ? `, por ${describe(dimensions)}` : "";
}
function scale(unit: ResultUnit): number {
  return unit === "money" || unit === "money_per_person" ? 2 : PRECISION;
}
/**
 * Compile the expression slice of a server-authorized dataset request. The source
 * projects exact fact names (including dots) as columns, money in integer cents,
 * distinct identities as keys and local periods as YYYY-MM or YYYY.
 * Always render GROUP BY, including the empty grouping set for scalar projections.
 * Apply groupBy before windows and orderBy before limiting. Only the projection
 * is rounded (PostgreSQL numeric, ties away from zero, ratios as fractions).
 */
export function compileExpressions(fact: ExpressionFact, input: object): Result {
  const parsed = request.safeParse(input);
  if (!parsed.success) return refused;
  const dimensions: Dimension[] = [];
  for (const name of parsed.data.groupBy) {
    const dimension = fact.dimensions.find((field) => field.name === name);
    if (!dimension || dimensions.includes(dimension)) return refused;
    dimensions.push(dimension);
  }
  const groups = dimensions.map((field) => sql.id(field.name));
  const names = new Set([...fact.dimensions, ...fact.measures].map((field) => field.name));
  const columns: Column[] = [];
  for (const entry of parsed.data.expressions) {
    if (names.has(entry.as)) return refused;
    names.add(entry.as);
    const value = visit({ fact, dimensions }, entry.expr);
    if (!value) return refused;
    columns.push({
      as: entry.as,
      unit: value.unit,
      formula: value.formula + groupingSuffix(entry.expr, dimensions),
      fragment: sql`round((${value.fragment})::numeric, ${scale(value.unit)})`,
    });
  }
  return {
    status: "ok" as const,
    columns,
    groupBy: groups.length > 0 ? groups : [sql`()`],
    orderBy: groups.map((group) => sql`${group} asc nulls last`),
  };
}
