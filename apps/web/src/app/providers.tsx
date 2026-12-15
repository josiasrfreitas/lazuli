"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { useState, type ReactNode } from "react";

import { StudentAvatarProvider } from "~/components/student-avatar";
import { ToastProvider } from "@lazuli/ui";

import { createTRPCClient, trpc } from "~/lib/trpc";

/**
 * Client-side providers for the whole app: TanStack Query cache, the tRPC hooks
 * bound to it, and the nuqs adapter that keeps filter state in the URL.
 * Both clients are created once per browser session via lazy `useState`.
 */

const STALE_TIME_MILLISECONDS = 30_000;

const HOME_KEPT_MILLISECONDS = 3_600_000;
/** What the Início and Analytics read. */
const HOME_READS = [
  [["dashboard"]],
  [["finance", "moneySeries"]],
  [["finance", "analytics"]],
] as const;

function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { staleTime: STALE_TIME_MILLISECONDS, refetchOnWindowFocus: false },
    },
  });
  // Coming back to the Início shows the last numbers at once, refreshed quietly behind them.
  for (const key of HOME_READS) client.setQueryDefaults(key, { gcTime: HOME_KEPT_MILLISECONDS });
  return client;
}

export function Providers({ children }: { children: ReactNode }): ReactNode {
  const [queryClient] = useState(createQueryClient);
  const [trpcClient] = useState(() => createTRPCClient());

  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <StudentAvatarProvider>
            <NuqsAdapter>{children}</NuqsAdapter>
          </StudentAvatarProvider>
        </ToastProvider>
      </QueryClientProvider>
    </trpc.Provider>
  );
}
