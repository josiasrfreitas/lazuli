import type { ApiClient } from "@lazuli/auth/capabilities";

import { dashboardRouter } from "../dashboard/router.js";
import { financeRouter } from "../finance/router.js";
import type { Context } from "../trpc/context.js";
import { createCallerFactory, router } from "../trpc/init.js";
import { catalogReadContext } from "./read-context.js";

/*
 * The existing reads the catalog may call, and nothing else: the dashboard reads and the finance
 * module's router (finance data only through the finance module, ADR 0018). Add a sub-router here
 * only when an item needs one of its reads. The callers are bound to a catalog read context, so
 * every procedure runs its own role and capability gates as the person, narrowed to the client,
 * and refuses every mutation (`trpc/init.ts`, client boundary).
 */
const catalogReadRouter = router({ dashboard: dashboardRouter, finance: financeRouter });
const createReadCaller = createCallerFactory(catalogReadRouter);

type ProcedureKind = { _def: { type: string } };

/**
 * The caller with every mutation removed from its type, so an item calling one does not compile.
 * The client boundary refuses mutations to a catalog read context at runtime as well.
 */
type QueriesOnly<Caller, Definition> = {
  [
    Key in keyof Caller & keyof Definition as Definition[Key] extends ProcedureKind
      ? Definition[Key]["_def"]["type"] extends "query"
        ? Key
        : never
      : Key
  ]: Definition[Key] extends ProcedureKind
    ? Caller[Key]
    : QueriesOnly<Caller[Key], Definition[Key]>;
};

export type CatalogReads = QueriesOnly<
  ReturnType<typeof createReadCaller>,
  (typeof catalogReadRouter)["_def"]["record"]
>;

/** The read procedures, called on behalf of `context`'s person through `client`. */
export function catalogReads(context: Context, client: ApiClient): CatalogReads {
  return createReadCaller(catalogReadContext(context, client));
}
