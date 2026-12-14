"use client";

import { httpBatchLink, httpLink, splitLink, type TRPCClientErrorLike } from "@trpc/client";
import { createTRPCReact } from "@trpc/react-query";
import type { UseTRPCQueryResult } from "@trpc/react-query/shared";
import superjson from "superjson";

import type { AppRouter } from "@lazuli/api";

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

// The home shell, chat composer and queue panel can each finish independently.
const independentReads = new Set([
  "dashboard.pedagogicalRetention",
  "teachers.metrics",
  "dashboard.pendingWork",
  "chat.status",
  "chat.models",
  "chat.myUsage",
]);

export function createTRPCClient(): TRPCClient {
  const options = { url: TRPC_ENDPOINT, transformer: superjson };
  return trpc.createClient({
    links: [
      splitLink({
        // Long-running aggregates must not hold other queries in the same HTTP response.
        condition: (op) => independentReads.has(op.path),
        true: httpLink(options),
        false: httpBatchLink(options),
      }),
    ],
  });
}
