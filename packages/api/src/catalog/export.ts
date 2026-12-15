import type { ResultColumn } from "./shape.js";
import type { CatalogExportRequest } from "./spec.js";
import { resultColumns } from "./result.js";
import { inputSchema, type CatalogInput } from "./input.js";
import type { Capability } from "@lazuli/auth/capabilities";

import { TABLE_EXPORT_CAPABILITIES } from "./table-capabilities.js";
import type { CatalogItem, JsonValue } from "./definition.js";
import {
  authorize,
  callCapabilities,
  columnRequires,
  missingCapability,
  findOffered,
  type Authorized,
  type CatalogSession,
  type Refused,
} from "./run.js";

/*
 * The permission seam for downloading a spreadsheet of a catalog block (chart on the first
 * sheet, formatted data on the second). The contract is fixed
 * here and in ADR 0030:
 *
 * - An export is always an `app` action: the person clicks a button on a block the interface
 *   rendered, and the web application asks on their behalf. The model never initiates one, so
 *   every other client is refused (`client`).
 * - The request carries the item key, the item's input and the block specification to draw,
 *   never rows from the browser.
 * - The job re-runs the item server-side as the requester, checking this function again with the
 *   requester's current profile at generation time, so a person who lost a capability between
 *   asking and generating gets nothing.
 * - Exporting may require more than viewing: the item's own `export.requires`, and the rule of
 *   the table-export listing the same data comes from (`export.listing`), taken from
 *   `TABLE_EXPORT_CAPABILITIES` rather than restated. A `new-pending` item is exported by
 *   SYSTEM_ADMIN only, which `authorize` already enforces for every use of such an item.
 */

/** What exporting `item` requires beyond viewing it. */
export function exportCapabilities(item: Pick<CatalogItem, "export">): Capability[] {
  const listing =
    item.export.listing === undefined ? [] : TABLE_EXPORT_CAPABILITIES[item.export.listing];
  return [...new Set([...(item.export.requires ?? []), ...listing])];
}

export type ExportDecision = { status: "allowed" } | Refused;

/** May this person, through this client, export the item `key` with `input`? */
function checkExport(
  session: Pick<CatalogSession, "staffUser" | "client" | "offersPendingItems" | "items">,
  { key, input }: { key: string; input?: JsonValue | undefined },
): Refused | (Authorized & { item: CatalogItem }) {
  if (session.client !== "app") return { status: "denied", dataClass: "client" } as const;
  const item = findOffered(session, key);
  if ("status" in item) return item;
  const decision = authorize(session, { item, input, extra: exportCapabilities(item) });
  return "status" in decision ? decision : { item, ...decision };
}

export function exportAccess(
  session: Parameters<typeof checkExport>[0],
  request: Parameters<typeof checkExport>[1],
): ExportDecision {
  const result = checkExport(session, request);
  return "status" in result ? result : { status: "allowed" };
}

type ExportPlan = {
  status: "allowed";
  item: CatalogItem;
  input: CatalogInput;
  columns: ResultColumn[];
  writtenCapabilities: Capability[];
  systemOnly: boolean;
};

export function planExport(
  session: CatalogSession,
  request: CatalogExportRequest,
): Refused | ExportPlan {
  const decision = checkExport(session, request);
  if ("status" in decision) return decision;
  const { item, input, groupBy } = decision;
  const columns = resultColumns(item, {
    groupBy,
    visible: (name) => missingCapability(session, columnRequires(item, name)) === null,
  });
  const writtenCapabilities = requiredClasses(request, { ...decision, columns });
  if (!writtenCapabilities)
    return {
      status: "invalid",
      message: "Confira as colunas selecionadas e use séries numéricas.",
    };
  return {
    status: "allowed",
    item,
    input,
    columns,
    writtenCapabilities,
    systemOnly: item.provenance.kind === "new-pending",
  };
}

// Stored classes can only raise the floor. Reconstruct the full projection from
// the saved grouping so missing metadata never hides a now-protected column.
export function minimumExportCapabilities(
  item: CatalogItem,
  request: CatalogExportRequest,
): Capability[] | null {
  const parsed = inputSchema(item).safeParse(request.input ?? {});
  if (!parsed.success) return null;
  const groupBy = parsed.data.groupBy ?? item.groupBy.default;
  const columns = resultColumns(item, { groupBy, visible: () => true });
  return requiredClasses(request, { item, input: parsed.data, groupBy, columns });
}

function requiredClasses(
  request: CatalogExportRequest,
  decision: Authorized & { item: CatalogItem; columns: ReturnType<typeof resultColumns> },
): Capability[] | null {
  const { input, item, columns } = decision;
  if (
    request.topPayers !== undefined &&
    (item.key !== "parcelas_vencidas" || input.sort || input.limit !== undefined)
  )
    return null;
  const types = new Map(columns.map((column) => [column.name, column.type]));
  const { chart } = request;
  if (
    (input.sort && !types.has(input.sort.column)) ||
    (chart &&
      (!types.has(chart.category) ||
        chart.series.some(
          ({ column }) => !["number", "money", "percent"].includes(types.get(column) ?? ""),
        )))
  )
    return null;
  return [
    ...new Set([
      ...item.requires,
      ...exportCapabilities(item),
      ...callCapabilities(item, decision),
      ...columns.flatMap((column) => columnRequires(item, column.name)),
    ]),
  ];
}
