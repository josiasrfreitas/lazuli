import { neutralRows } from "./neutral.js";
import type { Reason } from "./rejection.js";
import { modelClassRows } from "./class-labels.js";
import { TRPCError } from "@trpc/server";
import { createServiceLogger, safeError } from "@lazuli/logging";
import type { ApiClient, Capability } from "@lazuli/auth/capabilities";
import { saoPauloDateOnly } from "@lazuli/domain";

import type { StaffUser } from "../trpc/context.js";
import { holdsCapability, isAdministrator } from "../trpc/rbac.js";
import {
  CatalogInputError,
  type AppliedPeriod,
  type CatalogItem,
  type JsonValue,
  type MeasureUnit,
  type RequestedPeriod,
  type Row,
} from "./definition.js";
import { DEFAULT_ROW_LIMIT, describeIssues, inputSchema, type CatalogInput } from "./input.js";
import type { CatalogReads } from "./reads.js";
import { finishRows, resultColumns } from "./result.js";
import { modelReceivesRows, modelView, type ModelView, type ResultColumn } from "./shape.js";

/**
 * Who runs an item: the person proven by the session, the client they act through, and the read
 * procedures bound to both. Effective access is the person's capabilities intersected with the
 * client's scope (`holdsCapability` in `trpc/rbac.ts`, the same check every procedure uses).
 */
export type CatalogSession = {
  requestId?: string | undefined;
  staffUser: StaffUser | null;
  client: ApiClient;
  reads: CatalogReads;
  now: Date;
  /** Server setting: whether a non-`app` client is offered `new-pending` items. Off by default. */
  offersPendingItems: boolean;
  /** The registry, `CATALOG_ITEMS` outside tests. */
  items: readonly CatalogItem[];
};

/**
 * - a capability: the person, through this client, does not hold it;
 * - `administrative`: the caller is not signed in as an administrative profile. In this version
 *   the catalog is for administrative profiles only; a teacher is refused every item;
 * - `pending-validation`: a `new-pending` item, open to SYSTEM_ADMIN only;
 * - `client`: the action is not open to this client (exports are `app` only).
 */
export type DeniedClass =
  | Capability
  | "administrative"
  | "pending-validation"
  | "client"
  | "procedure";

/**
 * The result of running an item. A refusal is a value, not an exception: `denied` names the data
 * class refused and nothing else, not even whether data exists; `invalid` says what to change.
 * `rows` go to the interface; `model` is the only part meant for a language model.
 */
export type CatalogResult =
  | {
      status: "ok";
      item: string;
      columns: ResultColumn[];
      rows: Row[];
      period: AppliedPeriod;
      model: ModelView;
      definitions?: { name: string; label: string; description: string }[];
      analysis?: {
        asOf?: string;
        truncated?: boolean;
        excludedStudents?: number;
        coverage?: { unavailable: string[]; restricted: string[]; filtered: string[] };
        form?: string;
        relationship?: boolean;
        cuts?: string[];
        dimensions: { name: string; label: string; kind: "time" | "category" | "entity" }[];
        measures: {
          name: string;
          label: string;
          unit: MeasureUnit;
          description: string;
        }[];
        formulas: { name: string; formula: string; description: string; unit: MeasureUnit }[];
      };
    }
  | { status: "denied"; dataClass: DeniedClass }
  | { status: "invalid"; message: string; code?: Reason }
  | { status: "error" };

const logger = createServiceLogger("web");
const MONTH_LENGTH = 7;
const YEAR_LENGTH = 4;

function invalid(message: string): CatalogResult {
  return { status: "invalid", message };
}

/** The first capability of `capabilities` the session does not hold, or null. */
export function missingCapability(
  session: Pick<CatalogSession, "staffUser" | "client">,
  capabilities: readonly Capability[],
): DeniedClass | null {
  const { staffUser } = session;
  if (staffUser === null || !isAdministrator(staffUser)) return "administrative";
  const actor = { role: staffUser.role, client: session.client };
  return capabilities.find((capability) => !holdsCapability(actor, capability)) ?? null;
}

/** Whether the session sees `item` at all: a pending item is hidden from other clients by default. */
export function offered(
  session: Pick<CatalogSession, "client" | "offersPendingItems">,
  item: Pick<CatalogItem, "provenance">,
): boolean {
  return (
    item.provenance.kind !== "new-pending" ||
    session.client === "app" ||
    (!item.provenance.appOnly && session.offersPendingItems)
  );
}

/** Whether the item as a whole is refused: profile, pending validation, then its capabilities. */
export function itemRefusal(
  session: Pick<CatalogSession, "staffUser" | "client">,
  item: Pick<CatalogItem, "provenance" | "requires">,
): DeniedClass | null {
  const profile = missingCapability(session, []);
  if (profile !== null) return profile;
  if (item.provenance.kind === "new-pending" && session.staffUser?.role !== "SYSTEM_ADMIN")
    return "pending-validation";
  return missingCapability(session, item.requires);
}

function requestedPeriod(
  item: CatalogItem,
  { input, today }: { input: CatalogInput; today: string },
): RequestedPeriod {
  const period = input.period;
  if (item.period === "months") {
    const range = period !== undefined && "from" in period ? period : undefined;
    return range === undefined
      ? {
          kind: "months",
          from: `${today.slice(0, YEAR_LENGTH)}-01`,
          to: today.slice(0, MONTH_LENGTH),
        }
      : { kind: "months", from: range.from, to: range.to };
  }
  if (item.period === "semester")
    return {
      kind: "semester",
      semester: period !== undefined && "semester" in period ? period.semester : null,
    };
  return { kind: "none" };
}

/** Capabilities the parsed call adds to the item's: grouped dimensions and filters used. */
export function callCapabilities(
  item: CatalogItem,
  { input, groupBy }: { input: CatalogInput; groupBy: readonly string[] },
): Capability[] {
  const filters = Object.entries(input.filters ?? {})
    .filter(([, value]) => value !== undefined)
    .flatMap(([name]) => item.filters[name]?.requires ?? []);
  return [...groupBy.flatMap((name) => item.dimensions[name]?.requires ?? []), ...filters];
}

export function columnRequires(item: CatalogItem, name: string): readonly Capability[] {
  return (
    item.dimensions[name]?.requires ??
    item.measures[name]?.requires ??
    item.derived?.[name]?.requires ??
    []
  );
}

export type Authorized = { input: CatalogInput; groupBy: readonly string[] };
export type Refused = Extract<CatalogResult, { status: "denied" | "invalid" }>;

/**
 * The ordered checks before any read: the item as a whole, the input, then what the call asks for
 * (grouped dimensions, filters) plus `extra`, which exporting uses for its own requirements.
 */
export function authorize(
  session: Pick<CatalogSession, "staffUser" | "client">,
  {
    item,
    input: rawInput,
    extra = [],
  }: { item: CatalogItem; input: JsonValue | undefined; extra?: readonly Capability[] },
): Refused | Authorized {
  const whole = itemRefusal(session, item);
  if (whole !== null) return { status: "denied", dataClass: whole };
  const parsed = inputSchema(item).safeParse(rawInput ?? {});
  if (!parsed.success) return { status: "invalid", message: describeIssues(parsed.error) };
  const groupBy = parsed.data.groupBy ?? item.groupBy.default;
  const part = missingCapability(session, [
    ...callCapabilities(item, { input: parsed.data, groupBy }),
    ...extra,
  ]);
  return part === null ? { input: parsed.data, groupBy } : { status: "denied", dataClass: part };
}

/** Runs `item` for the session. Nothing is read before every check has passed. */
export async function runCatalogItem(
  session: CatalogSession,
  request: { item: CatalogItem; input?: JsonValue | undefined },
): Promise<CatalogResult> {
  try {
    return await executeItem(session, request);
  } catch (error) {
    if (error instanceof CatalogInputError) return invalid(error.message);
    if (error instanceof TRPCError && error.code === "FORBIDDEN")
      return { status: "denied", dataClass: "procedure" };
    const failure = safeError(error instanceof TRPCError ? (error.cause ?? error) : error);
    logger.error(
      {
        request_id: session.requestId,
        error_name: failure.error_name,
        error_code: failure.error_code,
        error_stack: failure.error_stack,
      },
      "Catalog read failed",
    );
    return { status: "error" };
  }
}

function nonAdditiveColumns(
  item: CatalogItem,
  {
    columns,
    client,
    rows,
  }: { columns: ResultColumn[]; client: CatalogSession["client"]; rows: Row[] },
): string[] {
  if (client !== "chat") return [];
  // A single visible row is its own summary. Hidden groups still need explicit additivity.
  if (rows.length === 1 && modelReceivesRows({ aggregated: true, columns, rows })) return [];
  return columns.filter((field) => !item.measures[field.name]?.additive).map((field) => field.name);
}

async function executeItem(
  session: CatalogSession,
  { item, input: rawInput }: { item: CatalogItem; input?: JsonValue | undefined },
): Promise<CatalogResult> {
  const decision = authorize(session, { item, input: rawInput });
  if ("status" in decision) return decision;
  const { input, groupBy } = decision;
  const today = saoPauloDateOnly(session.now);
  const output = await item.run(
    {
      period: requestedPeriod(item, { input, today }),
      groupBy,
      filters: definedFilters(input),
      today,
    },
    session.reads,
  );
  const columns = resultColumns(item, {
    groupBy,
    visible: (name) => missingCapability(session, columnRequires(item, name)) === null,
  });
  if (input.sort !== undefined && !columns.some((column) => column.name === input.sort?.column))
    return invalid(
      `sort.column: "${input.sort.column}" não está no resultado; use uma coluna retornada`,
    );
  const grouped = output.rows;
  const all = finishRows(item, { rows: grouped, columns, sort: input.sort });
  const rows = all.slice(0, input.limit ?? DEFAULT_ROW_LIMIT);
  return {
    status: "ok",
    item: item.key,
    columns,
    rows,
    period: output.period,
    definitions: columns.flatMap(({ name, label }) => {
      const field = item.measures[name] ?? item.derived?.[name];
      return field ? [{ name, label, description: field.humanDescription }] : [];
    }),
    model: modelView({
      item: item.key,
      includeAllGroups: session.client === "chat",
      nonAdditive: nonAdditiveColumns(item, { columns, client: session.client, rows: all }),
      period: output.period,
      aggregated:
        (groupBy.length > 0 || item.scalar === true) &&
        !Object.keys(input.filters ?? {}).some(
          (name) =>
            item.filters[name]?.identifiesPerson === true ||
            item.dimensions[name]?.identifiesPerson === true,
        ),
      limit: rows.length,
      columns,
      rows:
        session.client === "chat"
          ? neutralRows(all)
          : groupBy.includes("turma")
            ? finishRows(item, {
                rows: modelClassRows(grouped).toSorted((left, right) =>
                  String(left.turma).localeCompare(String(right.turma)),
                ),
                columns,
                sort: input.sort,
              })
            : all,
    }),
  };
}

function definedFilters(input: CatalogInput): Record<string, string> {
  return Object.fromEntries(
    Object.entries(input.filters ?? {}).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value]],
    ),
  );
}

/**
 * The item named `key` as the session sees it, or the `invalid` naming the keys it is offered. A
 * pending item hidden from the client is answered exactly like a key that does not exist.
 */
export function findOffered(
  session: Pick<CatalogSession, "client" | "offersPendingItems" | "items">,
  key: string,
): CatalogItem | Refused {
  const visible = session.items.filter((item) => offered(session, item));
  const item = visible.find((candidate) => candidate.key === key);
  return (
    item ?? {
      status: "invalid",
      message: `item "${key}" não existe; itens: ${visible.map((entry) => entry.key).join(", ")}`,
    }
  );
}

/** Runs the catalog item named `key`. */
export function runCatalogKey(
  session: CatalogSession,
  { key, input }: { key: string; input?: JsonValue | undefined },
): Promise<CatalogResult> {
  const item = findOffered(session, key);
  return "status" in item ? Promise.resolve(item) : runCatalogItem(session, { item, input });
}
