import type { MeasureUnit } from "../catalog/definition.js";
import type { ResultColumn, Row } from "../agent-data/index.js";
import { type Composition, Refusal, table, transform, type Table } from "./compose.js";
import type { Evidence, Reading } from "./evidence.js";
import type { ChatToolCallRecord } from "./store.js";
import { sourceMap } from "./claims.js";

type Sources = { readings: Reading[]; history: Evidence[] };
type Input = { evidence: Evidence; data: Table };
function input(id: string, context: Sources): Input {
  const item = sourceMap(
    context.readings.map((reading) => reading.evidence),
    context.history,
  ).get(id);
  if (!item) throw new Refusal("source");
  const local = context.readings[Number(id) - 1]?.result.rows;
  const data = table(id, { ...item, ...(local ? { local } : {}) });
  return { evidence: item, data };
}
function unit(value: string): MeasureUnit {
  switch (value) {
    case "people":
    case "lessons":
    case "money":
    case "ratio": {
      return value;
    }
    default: {
      return "count";
    }
  }
}
function numericType(kind: string): ResultColumn["type"] {
  if (kind === "money") return "money";
  return kind === "ratio" ? "percent" : "number";
}
function columns(data: Table): ResultColumn[] {
  const axes = data.axes.map(({ name, label }): ResultColumn => ({
    name,
    label,
    type: "category",
    identifiesPerson: data.hidden,
  }));
  const fields = data.fields.map(({ name, label, unit: kind }): ResultColumn => ({
    name,
    label,
    type: numericType(kind),
    identifiesPerson: false,
  }));
  return [...axes, ...fields];
}
function operations(request: Composition): string[] {
  return [
    ...(request.join ? ["join"] : []),
    ...(request.filter ? ["filter"] : []),
    ...(request.compute ? [request.compute.op] : []),
    ...(request.order ? ["order"] : []),
    ...(request.order?.rank ? ["rank"] : []),
    ...(request.order?.limit ? ["limit"] : []),
    ...(request.select ? ["select"] : []),
  ];
}
export function compositionAudit(request: Composition): ChatToolCallRecord {
  return {
    toolName: "compor",
    outcome: "error",
    dataClass: null,
    input: { operations: operations(request) },
  };
}
function projection(
  data: Table,
  { request, inputs }: { request: Composition; inputs: Evidence[] },
): Evidence {
  const original = inputs[0]!;
  const origins = inputs.flatMap((item) => item.origins ?? [item.request]);
  const fields = data.fields.map((field, index) => {
    const alias = request.select?.[index]?.alias;
    return alias ? { ...field, label: field.label.slice(alias.length + 2, -1) } : field;
  });
  return {
    request: { ...original.request, form: "table" },
    origins,
    operation: operations(request).join(", "),
    today: original.today,
    displayed: false,
    axes: data.axes,
    fields,
    totals: {},
    rows: data.hidden ? [] : data.entries.map((entry) => entry.values),
    omitted: 0,
    withheld: data.hidden ? data.entries.length : 0,
    private: data.hidden,
  };
}
function resultFor(
  data: Table,
  { evidence, rows }: { evidence: Evidence; rows: Row[] },
): Reading["result"] {
  const item = "compor";
  const period = { kind: "none" } as const;
  return {
    status: "ok",
    item,
    period,
    columns: columns(data),
    rows,
    model: {
      item,
      period,
      rowCount: rows.length,
      truncated: false,
      columns: [],
      rows: evidence.rows,
      withheld: evidence.withheld,
    },
    analysis: {
      form: "table",
      dimensions: data.axes.map((axis) => ({ ...axis, kind: data.hidden ? "entity" : "category" })),
      measures: data.fields.map((field) => ({
        name: field.name,
        label: field.label,
        unit: unit(field.unit),
        description: field.scope,
      })),
      formulas: [],
    },
  };
}
function localRows(data: Table, context: Sources): Row[] {
  // Restore only local display labels, never in the provider projection.
  return data.entries.map((entry) => {
    const row = { ...entry.values };
    for (const axis of data.axes) {
      const ref = entry.refs[axis.name]?.[0];
      if (!ref || axis.name === "bucket") continue;
      const [id, index, name] = ref.split(":");
      const local = context.readings[Number(id) - 1]?.result.rows[Number(index)];
      if (local && name && Object.hasOwn(local, name)) row[axis.name] = local[name] ?? null;
    }
    return row;
  });
}
function markPeriod(item: Input): void {
  const dates = item.evidence.request.period;
  if (!dates || item.evidence.operation) return;
  for (const field of item.data.fields) {
    field.label += " · " + dates.from + " a " + dates.to;
  }
}
function populationKey(item: Evidence): string {
  const { request, today } = item;
  return JSON.stringify([
    request.dataset,
    request.dataset === "fixed" ? request.key : null,
    today,
    request.period,
    request.filters,
  ]);
}
function denominator(left: Input, total: Input): void {
  if (
    total.data.hidden ||
    total.data.axes.length > 0 ||
    total.data.entries.length !== 1 ||
    total.evidence.operation
  )
    throw new Refusal("grain");
  if (populationKey(left.evidence) !== populationKey(total.evidence))
    throw new Refusal("population");
  left.data.denominator = total.data.entries[0]!;
}
function prepare(request: Composition, context: Sources): { data: Table; inputs: Evidence[] } {
  const left = input(request.source, context);
  const total = request.compute?.op === "share" ? request.compute.total : undefined;
  const inputs = [left.evidence];
  if (total) {
    if (request.join || request.filter || left.evidence.operation) throw new Refusal("population");
    const whole = input(total, context);
    denominator(left, whole);
    inputs.push(whole.evidence);
  }
  if (request.join) {
    const right = input(request.join, context);
    markPeriod(left);
    markPeriod(right);
    inputs.push(right.evidence);
    return { data: transform(left.data, { ...request, right: right.data }), inputs };
  }
  return { data: transform(left.data, request), inputs };
}
function traceSources(
  request: Composition,
  inputs: Evidence[],
): NonNullable<Reading["trace"]>["sources"] {
  const total = request.compute?.op === "share" ? request.compute.total : undefined;
  const ids = [request.source, request.join ?? total];
  return Object.fromEntries(
    inputs.map((item, index) => [
      ids[index]!,
      {
        axes: item.axes,
        origins: item.origins ?? [item.request],
        ...(item.operation ? { operation: item.operation } : {}),
        groups: item.rows.map((row) =>
          Object.fromEntries(item.axes.map((axis) => [axis.name, row[axis.name] ?? null])),
        ),
      },
    ]),
  );
}
export function composeReading(
  request: Composition,
  context: Sources & { audit: ChatToolCallRecord },
): Reading {
  const { audit } = context;
  const { data, inputs } = prepare(request, context);
  const evidence = projection(data, { request, inputs });
  const result = resultFor(data, { evidence, rows: localRows(data, context) });
  const names = result.columns.map((field) => field.name);
  const cells = data.entries.map((entry) =>
    Object.fromEntries(names.map((name) => [name, entry.refs[name] ?? []])),
  );
  const trace = {
    operation: request,
    sources: traceSources(request, inputs),
    cells,
    ...(data.groups ? { groups: data.groups } : {}),
  };
  audit.outcome = "ok";
  audit.input.rowCount = data.entries.length;
  return { result, evidence, audit, trace };
}
