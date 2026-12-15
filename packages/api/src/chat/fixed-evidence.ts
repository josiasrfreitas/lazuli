import { measureWords } from "./claims.js";
import { type CatalogEntry, type CatalogResult, type JsonValue } from "../agent-data/index.js";
import type { StaffUser } from "../trpc/context.js";
import type { Evidence } from "./evidence.js";
import { missingCapability } from "../catalog/run.js";
import { CATALOG_ITEMS } from "../catalog/registry.js";

export type FixedRequest = {
  dataset: "fixed";
  key: string;
  measures: string[];
  groupBy: string[];
  filters: { column: string; value: string }[];
  period?: { from: string; to: string };
  form?: string;
  sort?: JsonValue;
  limit?: number;
};
type Result = Extract<CatalogResult, { status: "ok" }>;

function dates({ period }: Result["model"]): Pick<FixedRequest, "period"> {
  if (period.kind === "months") return { period: { from: period.from, to: period.to } };
  if (period.kind === "semester") return { period: { from: period.start, to: period.end } };
  return {};
}
function isCalendarFilter(name: string, value: string): boolean {
  return (
    (name === "ano" && /^20\d{2}$/u.test(value)) ||
    (name === "mes" && /^20\d{2}-\d{2}$/u.test(value))
  );
}
function controlledFilters(
  item: CatalogEntry,
  raw: Record<string, JsonValue>,
): FixedRequest["filters"] {
  const filters = raw.filters;
  if (!filters || typeof filters !== "object" || Array.isArray(filters)) return [];
  return item.filters.flatMap((field) => {
    const value = filters[field.name];
    return typeof value === "string" &&
      (field.values?.includes(value) || isCalendarFilter(field.name, value)) &&
      !field.identifiesPerson
      ? [{ column: field.name, value }]
      : [];
  });
}
export function fixedEvidence(
  result: Result,
  { item, input, today }: { item: CatalogEntry; input: Record<string, JsonValue>; today: string },
): Evidence {
  const { model } = result;
  const axes = result.columns
    .filter((field) => item.dimensions.some((axis) => axis.name === field.name))
    .map(({ name, label }) => ({ name, label }));
  const fields = result.columns
    .filter(
      (field) =>
        item.columns.some((column) => column.name === field.name) && !field.identifiesPerson,
    )
    .map(({ name, label, type }) => ({
      name,
      label,
      unit: type === "percent" ? "ratio" : type,
      words: measureWords(name, label),
      scope: item.title,
    }));
  const request: FixedRequest = {
    dataset: "fixed",
    form: "table",
    ...(input.sort ? { sort: input.sort } : {}),
    ...(typeof input.limit === "number" ? { limit: input.limit } : {}),
    key: item.key,
    ...dates(model),
    measures: fields.map((field) => field.name),
    groupBy: axes.map((axis) => axis.name),
    filters: controlledFilters(item, input),
  };
  const rows = model.rows ?? [];
  const withheld = model.rows ? 0 : model.rowCount;
  return {
    request,
    ...(model.truncated ? { truncated: true } : {}),
    ...(!model.rows ? { private: true } : {}),
    axes,
    fields,
    today,
    displayed: false,
    rows,
    withheld,
    omitted: model.rows ? model.rowCount - rows.length : 0,
    totals:
      model.totals ??
      Object.fromEntries(
        model.columns.flatMap((field) =>
          field.name && field.sum !== undefined ? [[field.name, field.sum]] : [],
        ),
      ),
  };
}
export function authorizedFixed(request: FixedRequest, access: StaffUser): boolean {
  const item = CATALOG_ITEMS.find((entry) => entry.key === request.key);
  if (!item || item.provenance.kind === "new-pending" || !access.isEnabled) return false;
  const required = [
    ...item.requires,
    ...request.groupBy.flatMap((name) => item.dimensions[name]?.requires ?? []),
    ...request.filters.flatMap(({ column }) => item.filters[column]?.requires ?? []),
    ...request.measures.flatMap(
      (name) => item.measures[name]?.requires ?? item.derived?.[name]?.requires ?? [],
    ),
  ];
  return !missingCapability({ staffUser: access, client: "chat" }, required);
}
