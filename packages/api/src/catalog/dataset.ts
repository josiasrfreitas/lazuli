import type { AppliedPeriod, JsonValue, Row } from "./definition.js";
import {
  MAX_GROUPS,
  receivables,
  requestSchema,
  type DatasetRequest,
} from "./datasets/receivables.js";
import { missingCapability, type CatalogResult, type CatalogSession } from "./run.js";
import { MODEL_MIN_GROUP_SIZE, modelView, type ResultColumn } from "./shape.js";

const refused = { status: "invalid", message: "Consulta indisponível." } as const;
const fields = { ...receivables.dimensions, ...receivables.measures };
type Identity = Pick<CatalogSession, "staffUser" | "client">;
type Read = (request: DatasetRequest) => Promise<Row[]>;

function allowed(identity: Identity, request: DatasetRequest): boolean {
  const selected = [...request.groupBy, ...request.measures];
  if (request.sort && !selected.includes(request.sort.column)) return false;
  // Even a count across the school requires school-level access.
  const required = selected.map((name) => fields[name].requires);
  for (const filter of request.filters) required.push(fields[filter.column].requires);
  required.push("contracts-receivables");
  if (!request.groupBy.includes("pagador")) required.push("revenue-totals");
  return identity.staffUser?.isEnabled === true && missingCapability(identity, required) === null;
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

function project(request: DatasetRequest, all: Row[]): CatalogResult {
  const item = request.dataset;
  const columns = [...request.groupBy, ...request.measures].map((name) => column(name));
  const period: AppliedPeriod = request.period
    ? { kind: "months", ...request.period }
    : { kind: "none" };
  const rows = all
    .slice(0, request.limit)
    .map((row) => Object.fromEntries(columns.map(({ name }) => [name, row[name] ?? null])));
  // Never let a predicate, a private grouping or its cardinality affect a provider continuation.
  // A payer may occur in multiple groups. Never sum group sizes to qualify a small group.
  const privateQuery =
    request.filters.length > 0 ||
    request.period !== undefined ||
    request.groupBy.includes("pagador") ||
    // shape sums numeric columns. Distinct payer counts are not additive across groups.
    (request.groupBy.length > 0 && request.measures.includes("pagadores"));
  const small = all.some(
    (row) =>
      typeof row.pagadores !== "number" ||
      !Number.isSafeInteger(row.pagadores) ||
      row.pagadores < MODEL_MIN_GROUP_SIZE,
  );
  const model = modelView({
    item,
    period,
    columns,
    aggregated: !privateQuery && !small,
    groupSizeMeasure: "pagadores",
    limit: request.limit,
    rows: privateQuery || small ? [] : all,
  });
  return { status: "ok", item, period, columns, rows, model };
}

/** Only the test harness supplies the bounded transaction. No caller chooses identity or read. */
export async function runDataset(
  { identity, read }: { identity: Identity; read: Read },
  input: JsonValue,
): Promise<CatalogResult> {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success || !allowed(identity, parsed.data)) return refused;
  try {
    const rows = await read(parsed.data);
    return rows.length > MAX_GROUPS ? refused : project(parsed.data, rows);
  } catch {
    return { status: "error" };
  }
}
