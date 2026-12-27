"use client";

import { httpBatchLink, httpLink, splitLink, type TRPCClientErrorLike } from "@trpc/client";
import { createTRPCReact } from "@trpc/react-query";
import type { UseTRPCQueryResult } from "@trpc/react-query/shared";
import superjson from "superjson";

import type { AppRouter } from "@lazuli/api";

import { connectionFetch } from "./connection-fetch";

/**
 * The single import point for the tRPC client. Feature code talks to the BFF
 * through `trpc.*` hooks in a `logic.ts` module; nothing else imports
 * `@trpc/client` directly.
 *
 * `AppRouter` is a type-only import, so no server code reaches the browser bundle.
 * The endpoint stays relative: these hooks only fetch in the browser, where the
 * request lands on this app's own route handler.
 */

const TRPC_ENDPOINT = "/api/trpc";

export const trpc = createTRPCReact<AppRouter>();

/**
 * Return type of a `trpc.*.useQuery` hook, for annotating `logic.ts` hooks.
 * `ReturnType<typeof trpc.….useQuery>` does not work there: taking `typeof` of
 * the uncalled generic collapses the data type instead of inferring it.
 */
export type QueryResult<TData> = UseTRPCQueryResult<TData, TRPCClientErrorLike<AppRouter>>;

/** Error type of a failed `trpc.*` call, carrying the formatted `zodError`. */
export type ClientError = TRPCClientErrorLike<AppRouter>;

export type TRPCClient = ReturnType<typeof trpc.createClient>;

// The home shell, chat composer, queue panel and every fixed block can each finish
// independently: in one batch the slowest read would hold all the drawings back.
// Keep each large base64 transfer in a separate request or response.
const independentOperations = new Set([
  "admissions.placementUpload",
  "admissions.placementDownload",
  "teacherWorkspace.placementUpload",
  "teacherWorkspace.placementDownload",
  "classes.openSeats",
  "dashboard.activeStudents",
  "dashboard.continuityForecast",
  "dashboard.exitReasons",
  "dashboard.leadOrigins",
  "dashboard.pedagogicalDemand",
  "dashboard.pedagogicalIndicators",
  "dashboard.reenrollment",
  "dashboard.studentAges",
  "dashboard.teachingActivity",
  "finance.analytics",
  "finance.expenseCategories",
  "finance.largestExpenses",
  "finance.moneySeries",
  "finance.overdueList",
  // The whole finance page is this read: a slower one beside it must not hold it.
  "finance.studentLedger",
  "finance.payablesPosition",
  "finance.upcoming",
  "dashboard.pedagogicalRetention",
  // The renewal page is drawn from its own board; the class setup only completes it.
  "semesterOrganization.detail",
  "teachers.metrics",
  "dashboard.pendingWork",
  "chat.status",
  "chat.models",
  "chat.myUsage",
]);

export function createTRPCClient(): TRPCClient {
  const options = { url: TRPC_ENDPOINT, transformer: superjson, fetch: connectionFetch };
  return trpc.createClient({
    links: [
      splitLink({
        // Long-running aggregates must not hold other queries in the same HTTP response.
        condition: (op) => independentOperations.has(op.path),
        true: httpLink(options),
        false: httpBatchLink(options),
      }),
    ],
  });
}
