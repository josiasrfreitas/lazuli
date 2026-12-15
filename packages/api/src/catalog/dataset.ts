import { rejection } from "./rejection.js";
import { modelClassRows } from "./class-labels.js";
import type { AppliedPeriod, JsonValue, Row } from "./definition.js";
import {
  MAX_GROUPS,
  receivables,
  requestSchema,
  type DatasetRequest,
} from "./datasets/receivables.js";
import { missingCapability, type CatalogResult, type CatalogSession } from "./run.js";
import { modelView, type ResultColumn } from "./shape.js";

const refused = { status: "invalid", message: "Consulta indisponível." } as const;
const totals = "revenue-totals";
const fields = { ...receivables.dimensions, ...receivables.measures };
type Identity = Pick<CatalogSession, "staffUser" | "client">;

function requiredCapabilities(
  request: DatasetRequest,
): (typeof fields)[keyof typeof fields]["requires"][] {
  const selected = [
    ...request.groupBy,
    ...request.measures,
    ...request.filters.map((filter) => filter.column),
  ];
  const required = selected.map((name) => fields[name].requires);
  required.push("contracts-receivables");
  if (!request.groupBy.includes("pagador")) required.push(totals);
  return required;
}

export function datasetClass(request: DatasetRequest): "revenue-totals" | "contracts-receivables" {
  return requiredCapabilities(request).includes(totals) ? totals : "contracts-receivables";
}

function allowed(identity: Identity, request: DatasetRequest): boolean {
  if (request.measures.includes("ticket") && !request.groupBy.includes("mes")) return false;
  const selected = [...request.groupBy, ...request.measures];
  if (request.sort && !selected.includes(request.sort.column)) return false;
  return (
    identity.staffUser?.isEnabled === true &&
    missingCapability(identity, requiredCapabilities(request)) === null
  );
}

function column(name: keyof typeof fields): ResultColumn {
  const field = fields[name];
  return {
    name,
    label: field.label,
    type: field.type,
    identifiesPerson: field.privacy === "identifiesPerson",
    ...(field.type === "category" && field.privacy === "controlled"
      ? { controlled: true as const }
      : {}),
  };
}

export function projectDataset(request: DatasetRequest, all: Row[]): CatalogResult {
  if (all.length > MAX_GROUPS) return rejection("too_many_groups");
  const item = request.dataset;
  const modelColumns = [...request.groupBy, ...request.measures].map((name) => column(name));
  const columns = [...modelColumns];
  if (request.groupBy.includes("pagador")) {
    columns.push({
      name: "pagador_id",
      label: "Identificador do pagador",
      type: "text",
      identifiesPerson: true,
    });
  }
  const period: AppliedPeriod = request.period
    ? { kind: "months", ...request.period }
    : { kind: "none" };
  const rows = all
    .slice(0, request.limit)
    .map((row) => Object.fromEntries(columns.map(({ name }) => [name, row[name] ?? null])));
  const suppressed =
    request.filters.length > 0 ||
    request.period !== undefined ||
    modelColumns.some((field) => field.identifiesPerson);
  const model = modelView({
    item,
    period,
    columns: modelColumns,
    aggregated: !suppressed,
    nonAdditive: ["pagadores", "ticket"],
    limit: request.limit,
    rows: suppressed ? [] : modelClassRows(all),
  });
  const definitions = request.measures.map((name) => {
    const field = receivables.measures[name];
    return { name, label: field.label, description: field.humanDescription };
  });
  return { status: "ok", item, period, columns, rows, model, definitions };
}

export function validateDataset(
  identity: Identity,
  input: JsonValue,
): DatasetRequest | typeof refused {
  const parsed = requestSchema.safeParse(input);
  return parsed.success && allowed(identity, parsed.data) ? parsed.data : refused;
}
