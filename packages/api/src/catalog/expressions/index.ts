import { z } from "@lazuli/validators";

type Aggregate = "sum" | "count" | "count_distinct" | "avg" | "median" | "min" | "max";
type Unit = "money" | "people" | "lessons" | "count" | "ratio";
type ResultUnit = Unit | "money_per_person" | "scalar";
type Field = { name: string; label?: string };
type Measure = Field & {
  unit: Unit;
  aggregation: Exclude<Aggregate, "median" | "min" | "max"> | "ratio";
};
type Dimension = Field & { kind: "time" | "category" | "entity" };
export type ExpressionFact = {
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

// The adapter supplies Kysely's sql tag. The catalog has no database dependency.
type Sql<F> = {
  (parts: TemplateStringsArray, ...values: (F | number)[]): F;
  id(name: string): F;
  join(parts: readonly F[]): F;
};
type Value<F> = { fragment: F; formula: string; unit: ResultUnit; windowed: boolean };
const refused = { status: "invalid", message: "Consulta indisponível." } as const;
function label(field: Field): string {
  return (
    field.label ??
    field.name.split(".").at(-1)?.replaceAll("_", " ").replace(/^mes$/u, "mês") ??
    field.name
  );
}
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
          fn: z.enum(["sum", "count", "count_distinct", "avg", "median", "min", "max"]),
          args: z.tuple([z.string()]),
        })
        .strict(),
      z.object({ fn: z.enum(["share", "pct_change"]), args: z.tuple([child]) }).strict(),
      z.object({ fn: z.literal("div"), args: z.tuple([child, child]) }).strict(),
    ]),
  ]);
}
const request = z.object({
  groupBy: z.array(z.string()).max(2),
  expressions: z
    .array(
      z.object({ as: z.string().regex(/^[a-z][a-z0-9_]{0,62}$/u), expr: tree(MAX_DEPTH) }).strict(),
    )
    .min(1)
    .max(MAX_COLUMNS),
});
type Context<F> = { sql: Sql<F>; fact: ExpressionFact; dimensions: Dimension[] };
type Column<F> = { as: string; unit: ResultUnit; formula: string; fragment: F };
type Result<F> =
  | typeof refused
  | { status: "ok"; columns: Column<F>[]; groupBy: F[]; orderBy: F[] };
function quotient(left: ResultUnit, right: ResultUnit): ResultUnit | undefined {
  if (right === "scalar") return left;
  if (left === right) return "ratio";
  if (left === "money" && right === "people") return "money_per_person";
  return undefined;
}

function aggregation<F>(
  sql: Sql<F>,
  { fn, column }: { fn: Aggregate | "ratio"; column: F },
): { fragment: F; title: string } {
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
function aggregateUnit(measure: Measure, fn: Aggregate | "ratio"): Unit | undefined {
  const counting = fn === "count" || fn === "count_distinct";
  const identity = measure.aggregation === "count_distinct" || measure.aggregation === "count";
  if (identity && !counting) return undefined;
  if (fn === "sum" && measure.unit === "ratio") return undefined;
  return counting && !identity ? "count" : measure.unit;
}
function aggregate<F>(
  { sql, fact }: Context<F>,
  { name, explicit }: { name: string; explicit?: Aggregate },
): Value<F> | undefined {
  const measure = fact.measures.find((field) => field.name === name);
  if (!measure) return undefined;
  const fn = explicit ?? measure.aggregation;
  const unit = aggregateUnit(measure, fn);
  if (!unit) return undefined;
  const { fragment, title } = aggregation(sql, { fn, column: sql.id(measure.name) });
  return {
    fragment: unit === "money" ? sql`(${fragment}::numeric / 100)` : fragment,
    unit,
    windowed: false,
    formula: explicit ? `${title} ${label(measure)}` : label(measure),
  };
}
function windowValue<F>(
  { sql, dimensions }: Context<F>,
  { fn, value }: { fn: "share" | "pct_change"; value: Value<F> },
): Value<F> | undefined {
  if (value.windowed || value.unit === "scalar") return undefined;
  const amount = value.fragment;
  if (fn === "share")
    return {
      unit: "ratio",
      windowed: true,
      formula: `participação de ${value.formula} no total`,
      fragment: sql`(${amount}::numeric / nullif(sum(${amount}) over (), 0))`,
    };
  const times = dimensions.filter((field) => field.kind === "time");
  const time = times[0];
  if (!time || times.length !== 1) return undefined;
  const month = sql.id(time.name);
  const others = dimensions.filter((field) => field !== time).map((field) => sql.id(field.name));
  const partition = others.length > 0 ? sql`partition by ${sql.join(others)}` : sql``;
  const over = sql`over (${partition} order by ${month} asc)`;
  return {
    unit: "ratio",
    windowed: true,
    formula: `variação percentual de ${value.formula} em relação ao mês anterior`,
    fragment: sql`(case when lag(${month}) ${over} = ${month} - interval '1 month' then ${amount}::numeric / nullif(lag(${amount}) ${over}, 0) - 1 end)`,
  };
}

function divide<F>(
  sql: Sql<F>,
  { left, right }: { left: Value<F>; right: Value<F> },
): Value<F> | undefined {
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

function visit<F>(context: Context<F>, node: Node): Value<F> | undefined {
  if (typeof node === "string") return aggregate(context, { name: node });
  if (typeof node === "number")
    return {
      fragment: context.sql`${node}::numeric`,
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
  return right ? divide(context.sql, { left, right }) : undefined;
}
function scale(unit: ResultUnit): number {
  return unit === "money" || unit === "money_per_person" ? 2 : PRECISION;
}
/**
 * Compile the expression slice of a server-authorized dataset request. The source
 * projects exact fact names (including dots) as columns, money in integer cents,
 * distinct identities as keys and months as local first-of-month dates.
 * Apply groupBy before windows and orderBy before limiting. Only the projection
 * is rounded (PostgreSQL numeric, ties away from zero, ratios as fractions).
 */
export function compileExpressions<F>(
  { sql, fact }: { sql: Sql<F>; fact: ExpressionFact },
  input: object,
): Result<F> {
  const parsed = request.safeParse(input);
  if (!parsed.success) return refused;
  const dimensions: Dimension[] = [];
  for (const name of parsed.data.groupBy) {
    const dimension = fact.dimensions.find((field) => field.name === name);
    if (!dimension || dimensions.includes(dimension)) return refused;
    dimensions.push(dimension);
  }
  const groups = dimensions.map((field) => sql.id(field.name));
  const suffix =
    dimensions.length > 0 ? `, por ${dimensions.map((field) => label(field)).join(" e ")}` : "";
  const names = new Set([...fact.dimensions, ...fact.measures].map((field) => field.name));
  const columns: Column<F>[] = [];
  for (const entry of parsed.data.expressions) {
    if (names.has(entry.as)) return refused;
    names.add(entry.as);
    const value = visit({ sql, fact, dimensions }, entry.expr);
    if (!value) return refused;
    columns.push({
      as: entry.as,
      unit: value.unit,
      formula: value.formula + suffix,
      fragment: sql`round((${value.fragment})::numeric, ${scale(value.unit)})`,
    });
  }
  return {
    status: "ok" as const,
    columns,
    groupBy: groups,
    orderBy: groups.map((group) => sql`${group} asc nulls last`),
  };
}
