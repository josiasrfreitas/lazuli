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
  return { evidence: item, data: table(id, item, local) };
}
function unit(value: string): MeasureUnit {
  switch (value) {
    case "people":
    case "lessons":
    case "money":
    case "ratio":
      return value;
    default:
      return "count";
  }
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
    type: kind === "money" ? "money" : kind === "ratio" ? "percent" : "number",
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
function projection(data: Table, request: Composition, inputs: Evidence[]): Evidence {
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
function resultFor(data: Table, evidence: Evidence, rows: Row[]): Reading["result"] {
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
export function composeReading(
  request: Composition,
  context: Sources,
  audit: ChatToolCallRecord,
): Reading {
  const left = input(request.source, context);
  const right = request.join ? input(request.join, context) : undefined;
  const data = transform(left.data, request, right?.data);
  const inputs = right ? [left.evidence, right.evidence] : [left.evidence];
  const evidence = projection(data, request, inputs);
  const result = resultFor(data, evidence, localRows(data, context));
  const names = result.columns.map((field) => field.name);
  const cells = data.entries.map((entry) =>
    Object.fromEntries(names.map((name) => [name, entry.refs[name] ?? []])),
  );
  const trace = { operation: request, cells };
  audit.outcome = "ok";
  audit.input.rowCount = data.entries.length;
  return { result, evidence, audit, trace };
}
