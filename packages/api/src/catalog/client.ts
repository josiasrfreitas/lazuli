import { labelClasses } from "./class-labels.js";
import type { ApiClient } from "@lazuli/auth/capabilities";

import type { Context } from "../trpc/context.js";
import type { JsonValue } from "./definition.js";
import { CATALOG_ITEMS } from "./registry.js";
import { listCatalog, type CatalogListing } from "./listing.js";
import { catalogReads } from "./reads.js";
import { runCatalogKey, type CatalogResult, type CatalogSession } from "./run.js";

/** The narrow object a catalog client holds: list the items, run one. Nothing else. */
export type CatalogClient = {
  list: (audience?: "model") => CatalogListing;
  run: (key: string, input?: JsonValue) => Promise<CatalogResult>;
};

/** Server setting: offer `new-pending` items to clients other than `app`. Off unless `on`. */
function offersPendingItems(): boolean {
  return globalThis.process.env.CATALOG_CHAT_PENDING_ITEMS === "on";
}

/** A session for `context`'s person acting through `client`. */
export function catalogSession(context: Context, client: ApiClient): CatalogSession {
  const now = context.now ?? new Date();
  return {
    requestId: context.requestId,
    staffUser: context.staffUser,
    client,
    classLabels: (rows) => labelClasses(context.db, rows),
    reads: catalogReads({ ...context, now }, client),
    now,
    offersPendingItems: client !== "app" && offersPendingItems(),
    items: CATALOG_ITEMS,
  };
}

/** The catalog client over a session. */
export function catalogClient(session: CatalogSession): CatalogClient {
  return {
    list: (audience) => listCatalog(session, audience),
    run: (key, input) => runCatalogKey(session, { key, input }),
  };
}

/**
 * General in-process client. The chat stream uses chatCatalog below to bind a transaction per read.
 *
 * Build once per request from a fresh `createTRPCContext`. Never cache the client across
 * requests or conversation turns: a disabled or demoted person must lose access immediately
 * on the next request.
 * The returned client is bound to that person, acting through `chat`: what it can read is the
 * person's capabilities intersected with the chat's scope (never staff records), and it reaches
 * only catalog items, which reach only query procedures. `list()` is the same for every profile
 * except `allowed`. Use `listingForModel` for the chat prompt. `run()` never throws a
 * refusal: it resolves to `ok` (send `rows` to the interface and only `model` to the model),
 * `denied` (the data class, nothing else), `invalid` (a message the model can act on), or
 * `error` (no details). Do not hand the chat anything else: no router, no caller,
 * no database handle. `client` exists for the future command-line client (`cli`).
 */
export function createCatalogClientForRequest(
  context: Context,
  client: "chat" | "cli" = "chat",
): CatalogClient {
  return catalogClient(catalogSession(context, client));
}

/** Listing is pure. Acquire a fresh read-only transaction only while executing an item.
 * The tRPC caller expects a full Context, but only its query subset is reachable here. */
export function chatCatalog(
  identity: Pick<Context, "staffUser" | "requestId" | "now">,
  read: <T>(
    operation: (
      db: Omit<Context["db"], "$transaction" | "$connect" | "$disconnect" | "$extends" | "$on">,
    ) => Promise<T>,
  ) => Promise<T>,
): CatalogClient {
  const session = {
    ...identity,
    client: "chat" as const,
    now: identity.now ?? new Date(),
    offersPendingItems: false,
    items: CATALOG_ITEMS,
  };
  return {
    list: (audience) => listCatalog(session, audience),
    run: (key, input) =>
      read(async (db) => {
        const reads = catalogReads(
          { ...identity, now: session.now, db: db as Context["db"] },
          "chat",
        );
        return runCatalogKey(
          { ...session, reads, classLabels: (rows) => labelClasses(db, rows) },
          { key, input },
        );
      }),
  };
}
