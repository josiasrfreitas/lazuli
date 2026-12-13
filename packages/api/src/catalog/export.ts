import type { Capability } from "@lazuli/auth/capabilities";

import { TABLE_EXPORT_CAPABILITIES } from "../reports/artifact-access.js";
import type { CatalogItem, JsonValue } from "./definition.js";
import { authorize, findOffered, type CatalogSession, type Refused } from "./run.js";

/*
 * The permission seam for downloading a spreadsheet of a catalog block (chart on the first
 * sheet, formatted data on the second). The export itself is a later task; its contract is fixed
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
export function exportAccess(
  session: Pick<CatalogSession, "staffUser" | "client" | "offersPendingItems" | "items">,
  { key, input }: { key: string; input?: JsonValue | undefined },
): ExportDecision {
  if (session.client !== "app") return { status: "denied", dataClass: "client" };
  const item = findOffered(session, key);
  if ("status" in item) return item;
  const decision = authorize(session, { item, input, extra: exportCapabilities(item) });
  return "status" in decision ? decision : { status: "allowed" };
}
