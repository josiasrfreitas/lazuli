import type { ApiClient } from "@lazuli/auth/capabilities";

import type { Context } from "../trpc/context.js";

/*
 * How the catalog reads through existing procedures on the person's behalf.
 *
 * The base procedure (`trpc/init.ts`) refuses every procedure to a context whose client is not
 * `app`. The catalog still needs the existing reads when it runs an item for the chat, so it calls
 * them through a context made here. Such a context:
 * - keeps the same person (`staffUser`), so every role and capability gate of the procedure runs
 *   exactly as for the web application;
 * - narrows that person to the client's scope (`staffUser.client`), so the gates in `rbac.ts`
 *   refuse what the client may not carry, staff records for the chat, whatever the person holds;
 * - reaches queries only: the base procedure refuses it every mutation.
 *
 * The mark cannot be forged or copied: it is membership of a private set keyed by the object
 * itself, so spreading a marked context into a new object drops the mark and the new object is
 * refused. Only modules under `src/catalog/` may import this file; a test pins that.
 */

const catalogReadContexts = new WeakSet<Context>();

/** A context for the catalog's own reads, for `client`, on behalf of `context`'s person. */
export function catalogReadContext(context: Context, client: ApiClient): Context {
  const staffUser = context.staffUser === null ? null : { ...context.staffUser, client };
  const marked: Context = { ...context, staffUser, client };
  catalogReadContexts.add(marked);
  return marked;
}

/** Whether `context` was made by {@link catalogReadContext}. */
export function isCatalogReadContext(context: Context): boolean {
  return catalogReadContexts.has(context);
}
