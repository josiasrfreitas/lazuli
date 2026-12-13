import type { ApiClient } from "@lazuli/auth/capabilities";

import type { Context } from "../trpc/context.js";
import type { JsonValue } from "./definition.js";
import { CATALOG_ITEMS } from "./items/index.js";
import { listCatalog, type CatalogListing } from "./listing.js";
import { catalogReads } from "./reads.js";
import { runCatalogKey, type CatalogResult, type CatalogSession } from "./run.js";

/** The narrow object a catalog client holds: list the items, run one. Nothing else. */
export type CatalogClient = {
  list: () => CatalogListing;
  run: (key: string, input?: JsonValue) => Promise<CatalogResult>;
};

/** Server setting: offer `new-pending` items to clients other than `app`. Off unless `on`. */
function offersPendingItems(): boolean {
  return globalThis.process.env.CATALOG_CHAT_PENDING_ITEMS === "on";
}

/** A session for `context`'s person acting through `client`. */
export function catalogSession(context: Context, client: ApiClient): CatalogSession {
  return {
    staffUser: context.staffUser,
    client,
    reads: catalogReads(context, client),
    now: context.now ?? new Date(),
    offersPendingItems: client !== "app" && offersPendingItems(),
    items: CATALOG_ITEMS,
  };
}

/** The catalog client over a session. */
export function catalogClient(session: CatalogSession): CatalogClient {
  return {
    list: () => listCatalog(session),
    run: (key, input) => runCatalogKey(session, { key, input }),
  };
}

/**
 * The chat's only way into Lazuli's data, called in-process (no token over HTTP).
 *
 * Contract: pass the request context `createTRPCContext` built from the signed-in session. The
 * returned client is bound to that person, acting through `chat`: what it can read is the
 * person's capabilities intersected with the chat's scope (never staff records), and it reaches
 * only catalog items, which reach only query procedures. `list()` is the same for every profile
 * except `allowed`; `list().prompt` is the cacheable text for the model. `run()` never throws a
 * refusal: it resolves to `ok` (send `rows` to the interface and only `model` to the model),
 * `denied` (the data class, nothing else) or `invalid` (a message the model can act on). It may
 * throw for an infrastructure failure. Do not hand the chat anything else: no router, no caller,
 * no database handle. `client` exists for the future command-line client (`cli`).
 */
export function catalogClientFor(context: Context, client: "chat" | "cli" = "chat"): CatalogClient {
  return catalogClient(catalogSession(context, client));
}
