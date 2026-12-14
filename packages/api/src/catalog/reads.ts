import type { ApiClient } from "@lazuli/auth/capabilities";

import { dashboardRouter } from "../dashboard/router.js";
import { financeRouter } from "../finance/router.js";
import type { Context } from "../trpc/context.js";
import { createCallerFactory, router } from "../trpc/init.js";
import { catalogReadContext } from "./read-context.js";

/** Add only the named queries an item needs, retaining each procedure's own gates. */
export const catalogReadRouter = router({
  dashboard: {
    pedagogicalPeriods: dashboardRouter.pedagogicalPeriods, // administrative
    pedagogicalIndicators: dashboardRouter.pedagogicalIndicators, // administrative + teacher-performance by teacher
  },
  finance: {
    analytics: financeRouter.analytics, // revenue-totals
    expenseMonths: financeRouter.expenseMonths, // pending, app SYSTEM_ADMIN + expenses
    expenseCategories: financeRouter.expenseCategories, // pending, app SYSTEM_ADMIN + expenses
    payablesPosition: financeRouter.payablesPosition, // pending, app SYSTEM_ADMIN + expenses
    largestExpenses: financeRouter.largestExpenses, // pending, app SYSTEM_ADMIN + expenses
    expenseRevenue: financeRouter.expenseRevenue, // pending, app SYSTEM_ADMIN + expenses + revenue-totals
  },
});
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
