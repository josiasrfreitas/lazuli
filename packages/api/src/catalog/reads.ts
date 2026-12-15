import type { AnyTRPCQueryProcedure } from "@trpc/server";
import { calendarRouter } from "../calendar/router.js";
import type { ApiClient } from "@lazuli/auth/capabilities";

import { classesRouter } from "../classes/router.js";
import { semesterOrganizationRouter } from "../semester-organization/router.js";
import { teachersRouter } from "../teachers/router.js";
import { teachingProgramsRouter } from "../teaching-programs/router.js";
import { dashboardRouter } from "../dashboard/router.js";
import { financeRouter } from "../finance/router.js";
import type { Context } from "../trpc/context.js";
import { createCallerFactory, router } from "../trpc/init.js";
import { catalogReadContext } from "./read-context.js";

/** Add only the named queries an item needs, retaining each procedure's own gates. */
export const catalogReadRouter = router({
  dashboard: {
    adminMetrics: dashboardRouter.adminMetrics, // administrative
    enrollmentProduction: dashboardRouter.enrollmentProduction, // administrative
    home: dashboardRouter.home, // administrative + holdsCapability per queue and finance section
    leadPerformance: dashboardRouter.leadPerformance, // administrative
    pedagogicalDemand: dashboardRouter.pedagogicalDemand, // administrative
    pedagogicalRetention: dashboardRouter.pedagogicalRetention, // administrative + teacher-performance by teacher or teacher filter
    pedagogicalRetentionTeachers: dashboardRouter.pedagogicalRetentionTeachers, // administrative
    pendingLessonSummaries: dashboardRouter.pendingLessonSummaries, // teacher-performance
    placementDemand: dashboardRouter.placementDemand, // administrative
    schoolRetention: dashboardRouter.schoolRetention, // administrative
    teachingActivity: dashboardRouter.teachingActivity, // administrative
    weeklyAttendance: dashboardRouter.weeklyAttendance, // administrative
    pedagogicalPeriods: dashboardRouter.pedagogicalPeriods, // administrative
    pedagogicalIndicators: dashboardRouter.pedagogicalIndicators, // administrative + teacher-performance by teacher
  },
  finance: {
    contractClosings: financeRouter.contractClosings, // revenue-totals
    installments: financeRouter.installments, // contracts-receivables
    listContracts: financeRouter.listContracts, // contracts-receivables
    overdueList: financeRouter.overdueList, // contracts-receivables
    receivablesSnapshot: financeRouter.receivablesSnapshot, // revenue-totals
    analytics: financeRouter.analytics, // revenue-totals
    expenseMonths: financeRouter.expenseMonths, // pending, app SYSTEM_ADMIN + expenses
    expenseCategories: financeRouter.expenseCategories, // pending, app SYSTEM_ADMIN + expenses
    payablesPosition: financeRouter.payablesPosition, // pending, app SYSTEM_ADMIN + expenses
    largestExpenses: financeRouter.largestExpenses, // pending, app SYSTEM_ADMIN + expenses
    expenseRevenue: financeRouter.expenseRevenue, // pending, app SYSTEM_ADMIN + expenses + revenue-totals
  },
  classes: {
    list: classesRouter.list, // administrative
    rosterAverages: classesRouter.rosterAverages, // administrative
  },
  semesterOrganization: {
    detail: semesterOrganizationRouter.detail, // administrative
  },
  teachers: {
    list: teachersRouter.list, // staff-records
    metrics: teachersRouter.metrics, // teacher-performance
  },
  teachingPrograms: {
    directory: teachingProgramsRouter.directory, // administrative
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

// Flat keys match appRouter. This router has no dynamic fallback to the application router.
export const schoolQueries = {
  "classes.list": classesRouter.list,
  "classes.openSeats": classesRouter.openSeats,
  "classes.roster": classesRouter.roster,
  "teachers.directory": teachersRouter.directory,
  "teachers.agenda": teachersRouter.agenda,
  "calendar.academic.year": calendarRouter.academic.year,
} satisfies Record<string, AnyTRPCQueryProcedure>;
const schoolCaller = createCallerFactory(router(schoolQueries));
export function schoolReads(context: Context): ReturnType<typeof schoolCaller> {
  return schoolCaller(catalogReadContext(context, "chat"));
}
