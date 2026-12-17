import { z } from "zod/v4";
import { chartForms } from "./answer.js";

const field = z.string();
const width = z.enum(["full", "half"]);
const chartStyle = z.strictObject({
  sort: z.enum(["as-given", "value-desc", "value-asc", "label"]),
  top: z.number().nullable(),
  labels: z.enum(["none", "value", "percent", "both"]),
  legend: z.enum(["auto", "hidden"]),
  highlight: z.array(field),
  reference: z.enum(["mean", "median"]).nullable(),
  palette: z.enum(["categorical", "sequential", "status"]),
  subtitle: field.nullable(),
});
const tableStyle = z.strictObject({
  sort: z.strictObject({ column: field, direction: z.enum(["asc", "desc"]) }).nullable(),
  rows: z.number().nullable(),
  totals: z.array(field),
  bars: z.array(field),
  emphasis: field.nullable(),
  groupBy: field.nullable(),
  density: z.enum(["normal", "compact"]),
});
const metric = z.strictObject({ result: field, column: field, label: field });
const data = { result: field, title: field };
const legacy = z.strictObject({ type: z.literal("chart"), ...data, ["x"]: field, ["y"]: field });
const chart = legacy.extend({
  form: z.enum(chartForms),
  extra: z.array(field),
  split: field.nullable(),
});
const table = z.strictObject({ type: z.literal("table"), ...data, columns: z.array(field) });
export const part = z.union([
  z.strictObject({ type: z.literal("text"), text: field }),
  chart.extend({ width, style: chartStyle.nullable() }),
  table.extend({ width, style: tableStyle.nullable() }),
  z.strictObject({
    type: z.literal("numbers"),
    width,
    items: z.array(metric.extend({ compare: metric.nullable() })),
  }),
]);
const defaults = { width: "full", style: null } as const;
export const storedPart = z.union([
  part,
  chart.transform((value) => ({ ...value, ...defaults })),
  table.transform((value) => ({ ...value, ...defaults })),
  legacy,
]);
export type Candidate = z.infer<typeof storedPart>;
export type NumberRequest = Extract<Candidate, { type: "numbers" }>;
