import { isDeepStrictEqual } from "node:util";
import type { JsonValue } from "../../catalog/definition.js";
import { CalculationError } from "../codes.js";
import { check, num, round } from "./metrics.js";
import type { Result, Results, Row, Cell } from "../result.js";
import type { Input } from "./contract.js";

function object(value: JsonValue | undefined): value is Input {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Lower only complete, unambiguous forms. Unknown keys must still reach validation.
function expand(step: JsonValue, index: number): JsonValue[] {
  if (!object(step)) return [step];
  if (
    step.op === "filter" &&
    (step.value === undefined || step.value === null) &&
    (step.test === "notnull" || step.test === "isnull")
  )
    return [{ ...step, test: step.test === "notnull" ? "ne" : "eq", value: null }];
  if (step.op === "formula" && Object.keys(step).toSorted().join(" ") === "expression name op")
    return [{ op: "compute", column: step.name!, expression: step.expression! }];
  return expandGroup(looseTotals(step), index);
}
/** Totals without a source are the group of everything left by the steps before. */
function looseTotals(step: Input): Input {
  if (step.op !== "totals" || !object(step.metrics) || Object.keys(step).length !== 2) return step;
  const specs = Object.values(step.metrics);
  const loose = specs.every((spec) => typeof spec === "string" && !/^r\d+\b/u.test(spec));
  return loose ? { op: "group", by: [], metrics: step.metrics } : step;
}
/** `r6:contratos` can only be one number when r6 has one row. */
function singleValue(step: JsonValue, tables: Result[]): JsonValue {
  if (!object(step) || step.op !== "totals" || !object(step.metrics)) return step;
  const metrics = Object.entries(step.metrics).map(([name, spec]): [string, JsonValue] => {
    const [, id, column] = (typeof spec === "string" && /^(r\d+):(\w+)$/u.exec(spec)) || [];
    const [row, ...others] = tables.find((table) => table.name === id)?.rows ?? [];
    const single = !!column && !!row && others.length === 0 && typeof row[column] === "number";
    return [name, single ? id + ":sum:" + column : spec];
  });
  return { ...step, metrics: Object.fromEntries(metrics) };
}
function expandGroup(step: Input, index: number): JsonValue[] {
  if (
    step.op !== "group" ||
    !object(step.metrics) ||
    !(step.by === undefined || (Array.isArray(step.by) && step.by.length === 0)) ||
    Object.keys(step).some((key) => !["op", "metrics", "by"].includes(key))
  )
    return [step];
  const entries = Object.entries(step.metrics);
  return entries.length === 0 ? [step] : expandMetrics(step, { entries, index });
}
function expandMetrics(
  step: Input,
  { entries, index }: { entries: [string, JsonValue][]; index: number },
): JsonValue[] {
  const first = entries[0];
  if (entries.length === 1 && first && typeof first[1] === "string") {
    const match = /^count_?if:([a-zA-Z_]\w*)=(true|false)$/u.exec(first[1]);
    if (match)
      return [
        { op: "filter", column: match[1]!, test: "eq", value: match[2] === "true" },
        { op: "group", metrics: { [first[0]]: "count" } },
      ];
  }
  if (index !== 0) return [step];
  const totals: [string, string][] = [];
  for (const [key, spec] of entries) {
    const match =
      typeof spec === "string" &&
      /^(sum|avg|count|distinct|min|max):(r[1-9]\d*)\.([a-zA-Z_]\w*)$/u.exec(spec);
    if (!match) return [step];
    totals.push([key, match[2] + ":" + match[1] + ":" + match[3]]);
  }
  if (new Set(totals.map(([, spec]) => spec)).size !== totals.length) return [step];
  return [{ op: "totals", metrics: Object.fromEntries(totals) }];
}

function rightColumn(step: JsonValue, tables: Result[]): JsonValue {
  if (
    !object(step) ||
    step.op !== "filter" ||
    typeof step.column !== "string" ||
    !step.column.endsWith("_right") ||
    tables.length !== 2
  )
    return step;
  const field = step.column.slice(0, -"_right".length);
  if (
    !tables.every(
      (table) =>
        table.columns.some((col) => col.name === field) &&
        !table.columns.some((col) => col.name === step.column),
    )
  )
    return step;
  return { ...step, column: tables[1]!.name + "_" + field };
}
export function normalizeSteps(raw: JsonValue | undefined, tables: Result[]): JsonValue[] {
  let list = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw) as JsonValue;
    } catch {
      throw new CalculationError(
        "calc_steps_invalid",
        "Corrija o JSON de steps. Use um array de objetos com op.",
      );
    }
  }
  check(
    Array.isArray(list) && list.length > 0 && list.length <= maxSteps,
    "Informe de 1 a 32 passos em um array.",
  );
  const first = list[0];
  const join = object(first) && first.op === "join" && first.right === tables[1]?.name;
  const steps = list.flatMap((item, index) => expand(singleValue(item, tables), index));
  // Later steps may name a column of their own that way, so only filters right after the join
  // count. A sort between them keeps the columns as they are.
  const later = steps.findIndex(
    (step, index) => index > 0 && !(object(step) && (step.op === "filter" || step.op === "sort")),
  );
  const last = later === -1 ? steps.length : later;
  const expanded = steps.map((step, index) =>
    join && index < last ? rightColumn(step, tables) : step,
  );
  check(expanded.length <= maxSteps, "Use até 32 passos contando filter e group separadamente.");
  return expanded;
}

function complete(original: Result, first: Result): boolean {
  return (
    original.name === first.name &&
    original.name.startsWith("lista_") &&
    !original.coverage &&
    !original.partial &&
    !original.limited &&
    !original.joined &&
    isDeepStrictEqual(original.columns, first.columns)
  );
}
function period(table: Result, first: Result): [string, string] | undefined {
  const { de, ate, ...filters } = table.filters;
  const { de: start, ate: end, ...base } = first.filters;
  if (
    typeof de !== "string" ||
    typeof ate !== "string" ||
    de > ate ||
    !start ||
    !end ||
    !isDeepStrictEqual(filters, base)
  )
    return;
  if (!table.rows.every(({ data }) => typeof data === "string" && data >= de && data <= ate))
    return;
  return [de, ate];
}

// An implicit union is safe only for full reads partitioned by the actual row date.
// Keep all scopes and apply the same size limits as for a single input.
export function groupInputs(
  raw: JsonValue | undefined,
  { tables, results }: { tables: Result[]; results: Results },
): Result[] {
  if (
    tables.length < 2 ||
    !Array.isArray(raw) ||
    !raw.some((step) => object(step) && step.op === "group") ||
    raw.some((step) => object(step) && (step.op === "join" || step.op === "totals"))
  )
    return tables;
  const first = results.get(tables[0]!.name)!;
  const ranges: [string, string][] = [];
  for (const table of tables) {
    if (!complete(results.get(table.name)!, first)) return tables;
    const range = period(table, first);
    if (!range || ranges.some(([from, to]) => range[0] <= to && range[1] >= from)) return tables;
    ranges.push(range);
  }
  const rows = tables.flatMap((table) => table.rows);
  return [
    {
      ...tables[0]!,
      rows,
      total: rows.length,
      coverage: tables.flatMap((table) => table.coverage ?? []),
    },
  ];
}

const relativeFields = "column base by as";
const maxSteps = 32;
type Arithmetic = { scale: boolean; column: string; operator: string; base: string };
export function parseArithmetic(expression: string): Arithmetic {
  check(
    typeof expression === "string",
    "Informe expression em texto, por exemplo total / quantidade.",
  );
  const scale = /^100(?:\.0)?\s*\*\s*/u;
  const text = expression.trim();
  const match = /^([a-zA-Z_]\w*)\s*([/-])\s*([a-zA-Z_]\w*|\d+)$/u.exec(text.replace(scale, ""));
  check(
    !!match,
    "Use coluna / contagem, 100 * parte / total ou coluna - base. Para a média, use avg:coluna no group.",
  );
  check(!scale.test(text) || match[2] === "/", "Para percentual use 100 * parte / total.");
  return { scale: scale.test(text), column: match[1]!, operator: match[2]!, base: match[3]! };
}
export function arithmeticValue(
  record: Row,
  { column, base, ratio }: { column: string; base: string; ratio: boolean },
): Cell {
  const { [column]: value = null, [base]: divisor = null } = record;
  const operand = ratio ? divisor : Number(base);
  if (value === null || operand === null || (ratio && operand === 0)) return null;
  return round(ratio ? num(value) / num(operand) : num(value) - num(operand));
}
export function validate(step: Input, index: number): void {
  check(step && typeof step.op === "string", "Cada passo precisa de op.");
  if (step.op === "group" && object(step.metrics)) {
    const expressions = Object.values(step.metrics);
    check(
      new Set(expressions).size === expressions.length,
      'Duas métricas fazem a mesma conta. Filtre antes ou use a coluna própria. Para fontes distintas comece com {"op":"totals","metrics":{"a":"r1:count","b":"r2:count"}}.',
    );
  }
  const allowed: Record<string, string> = {
    derive: "column expression",
    compute: "column expression",
    filter: "column test value",
    sort: "column direction limit",
    distinct: "by",
    select: "columns",
    join: "by right rightBy kind",
    group: "by metrics",
    pivot: "by axis metric",
    totals: "metrics",
    share: relativeFields,
    period: "column unit as",
    diff: relativeFields,
    variation: relativeFields,
  };
  if (Object.hasOwn(allowed, step.op)) {
    const keys = allowed[step.op]!.split(" ");
    check(
      Object.keys(step).every((field) => field === "op" || keys.includes(field)),
      "Campos não aceitos: " +
        Object.keys(step)
          .filter((field) => field !== "op" && !keys.includes(field))
          .join(", ") +
        ". Passo " +
        (index + 1) +
        " (" +
        step.op +
        ") aceita apenas " +
        keys.join(", ") +
        ". Separe operações em passos.",
    );
  }
}
