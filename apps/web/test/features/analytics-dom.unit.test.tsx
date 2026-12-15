import assert from "node:assert/strict";
import { after, it } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { JSDOM } from "jsdom";
import { act, useSyncExternalStore, type ReactElement } from "react";

// Install the document before React DOM chooses its browser effects.
const dom = new JSDOM("<body></body>", {
  pretendToBeVisual: true,
  url: "http://lazuli.test/analytics",
});
const { window } = dom;
Object.assign(globalThis, {
  window,
  self: window,
  document: window.document,
  location: window.location,
  history: window.history,
  localStorage: window.localStorage,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  IS_REACT_ACT_ENVIRONMENT: true,
});
after(() => window.close());

const { createRoot } = await import("react-dom/client");
const { SearchParamsContext } =
  await import("next/dist/shared/lib/hooks-client-context.shared-runtime.js");
const { AppRouterContext } =
  await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
const { createTRPCClient, trpc } = await import("../../src/lib/trpc.js");
const { StaffAccessProvider } = await import("../../src/lib/staff-access-context.js");
const { AnalyticsPage } = await import("../../src/features/analytics/analytics-page.js");

/** Runs a change and lets React and the lazy module bodies finish. */
async function settle(work: () => void): Promise<void> {
  await act(async () => {
    work();
    await Promise.resolve();
  });
}

// The address as Next keeps it: history writes reach `useSearchParams`, as in the app router.
const listeners = new Set<() => void>();
const notify = (): void => {
  for (const listener of listeners) listener();
};
for (const method of ["pushState", "replaceState"] as const) {
  const original = window.history[method].bind(window.history);
  window.history[method] = (...args: Parameters<History["pushState"]>) => {
    original(...args);
    notify();
  };
}
function useAddress(): string {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => window.location.search,
  );
}
const router = {
  back: () => {},
  forward: () => {},
  refresh: () => {},
  prefetch: () => {},
  push: (href: string) => window.history.pushState(null, "", href),
  replace: (href: string) => window.history.replaceState(null, "", href),
};

function Page({ personId }: { personId: string }): ReactElement {
  const search = useAddress();
  return (
    <AppRouterContext.Provider value={router}>
      <SearchParamsContext.Provider value={new URLSearchParams(search)}>
        <AnalyticsPage personId={personId} today="2026-05-20" />
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>
  );
}

const key = (person: string): string => `lazuli.analytics.v2:${person}`;
type Stored = { module: string; addresses: Record<string, Record<string, string>> };
const stored = (person: string): Stored =>
  JSON.parse(window.localStorage.getItem(key(person)) ?? "null") as Stored;

function seed(): void {
  window.localStorage.clear();
  window.localStorage.setItem(
    key("one"),
    JSON.stringify({
      module: "financeiro",
      addresses: { financeiro: { meses: "24" } },
    }),
  );
  window.localStorage.setItem(
    key("two"),
    JSON.stringify({
      module: "turmas",
      addresses: { turmas: { meses: "24" } },
    }),
  );
}

async function mountAs(person: string): Promise<{
  rerender: (next: string, address?: string) => Promise<void>;
  unmount: () => Promise<void>;
}> {
  const host = document.createElement("div");
  document.body.append(host);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRoot(host);
  const tree = (id: string): ReactElement => (
    <trpc.Provider client={createTRPCClient()} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <StaffAccessProvider role="ADMIN">
          <Page personId={id} />
        </StaffAccessProvider>
      </QueryClientProvider>
    </trpc.Provider>
  );
  await settle(() => {
    root.render(tree(person));
  });
  return {
    rerender: async (next, address) => {
      await settle(() => {
        // The person and the address change in the same render, as a session switch would.
        if (address !== undefined) window.history.replaceState(null, "", address);
        root.render(tree(next));
      });
    },
    unmount: async () => {
      await settle(() => {
        root.unmount();
      });
      queryClient.clear();
      host.remove();
    },
  };
}

void it("a new person on a clean address gets their own section and period back", async () => {
  seed();
  window.history.replaceState(null, "", "/analytics");
  const page = await mountAs("one");
  assert.equal(window.location.search, "?modulo=financeiro&meses=24");
  await page.rerender("two", "/analytics");
  assert.equal(window.location.search, "?modulo=turmas&meses=24");
  assert.deepEqual(stored("two").addresses, { turmas: { meses: "24" } });
  await page.unmount();
});

void it("the address the previous person left is not taken for the new person's link", async () => {
  seed();
  window.history.replaceState(null, "", "/analytics");
  const page = await mountAs("one");
  assert.equal(window.location.search, "?modulo=financeiro&meses=24");
  await page.rerender("two");
  assert.equal(window.location.search, "?modulo=turmas&meses=24");
  assert.equal(stored("two").module, "turmas");
  assert.deepEqual(stored("two").addresses, { turmas: { meses: "24" } });
  await page.unmount();
});

void it("a period without modulo stays with the previous person", async () => {
  seed();
  window.localStorage.removeItem(key("one"));
  window.history.replaceState(null, "", "/analytics");
  const page = await mountAs("one");
  await settle(() => {
    window.history.pushState(null, "", "/analytics?meses=12");
  });
  assert.equal(window.location.search, "?meses=12");
  await page.rerender("two");
  assert.deepEqual(stored("two").addresses, { turmas: { meses: "24" } });
  assert.equal(window.location.search, "?modulo=turmas&meses=24");
  await page.unmount();
});

void it("a link the new person follows still opens what it names", async () => {
  seed();
  window.history.replaceState(null, "", "/analytics");
  const page = await mountAs("one");
  await page.rerender("two", "/analytics?modulo=financeiro&meses=12");
  assert.equal(window.location.search, "?modulo=financeiro&meses=12");
  assert.equal(stored("two").module, "financeiro");
  await page.unmount();
});
