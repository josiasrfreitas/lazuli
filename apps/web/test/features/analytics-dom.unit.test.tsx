import assert from "node:assert/strict";
import { after, it } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { JSDOM } from "jsdom";
import { act, useSyncExternalStore, type ReactElement, type ReactNode } from "react";

import copyPt from "../../src/i18n/pt.js";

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
const { AnalyticsMetrics, MonthlyTable } =
  await import("../../src/features/finance-analytics/finance-analytics-page.js");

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
      layouts: {},
      addresses: { financeiro: { ano: "2025" } },
    }),
  );
  window.localStorage.setItem(
    key("two"),
    JSON.stringify({
      module: "pedagogico",
      layouts: {},
      addresses: { pedagogico: { secao: "espera" } },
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

void it("a new person on a clean address gets their own module and subject back", async () => {
  seed();
  window.history.replaceState(null, "", "/analytics");
  const page = await mountAs("one");
  assert.equal(window.location.search, "?modulo=financeiro&ano=2025");
  await page.rerender("two", "/analytics");
  assert.equal(window.location.search, "?modulo=pedagogico&secao=espera");
  assert.deepEqual(stored("two").addresses, { pedagogico: { secao: "espera" } });
  await page.unmount();
});

void it("the address the previous person left is not taken for the new person's link", async () => {
  seed();
  window.history.replaceState(null, "", "/analytics");
  const page = await mountAs("one");
  assert.equal(window.location.search, "?modulo=financeiro&ano=2025");
  await page.rerender("two");
  assert.equal(window.location.search, "?modulo=pedagogico&secao=espera");
  assert.equal(stored("two").module, "pedagogico");
  assert.deepEqual(stored("two").addresses, { pedagogico: { secao: "espera" } });
  await page.unmount();
});

void it("a section without modulo stays with the previous person", async () => {
  seed();
  window.localStorage.removeItem(key("one"));
  window.history.replaceState(null, "", "/analytics");
  const page = await mountAs("one");
  await settle(() => {
    window.history.pushState(null, "", "/analytics?secao=indicadores");
  });
  assert.equal(window.location.search, "?secao=indicadores");
  await page.rerender("two");
  assert.deepEqual(stored("two").addresses, { pedagogico: { secao: "espera" } });
  assert.equal(window.location.search, "?modulo=pedagogico&secao=espera");
  await page.unmount();
});

void it("a link the new person follows still opens what it names", async () => {
  seed();
  window.history.replaceState(null, "", "/analytics");
  const page = await mountAs("one");
  await page.rerender("two", "/analytics?modulo=financeiro&ano=2024");
  assert.equal(window.location.search, "?modulo=financeiro&ano=2024");
  assert.equal(stored("two").module, "financeiro");
  await page.unmount();
});

const YEAR = 2025;
const finance = {
  year: YEAR,
  asOf: "2025-06-15",
  months: Array.from({ length: 12 }, (_unused, index) => ({
    month: `${YEAR}-${String(index + 1).padStart(2, "0")}`,
    expectedCents: 100_000,
    receivedCents: 90_000,
    balanceCents: 10_000,
  })),
  methods: [],
  aging: [],
  receivedCents: 1_080_000,
  expectedCents: 1_200_000,
  overdueCents: 30_000,
  overduePayers: 2,
  maturedCents: 600_000,
  settledMaturedCents: 570_000,
};

async function render(
  element: ReactNode,
): Promise<{ host: HTMLElement; done: () => Promise<void> }> {
  const host = document.createElement("div");
  document.body.append(host);
  const queryClient = new QueryClient();
  const root = createRoot(host);
  await settle(() => {
    root.render(
      <trpc.Provider client={createTRPCClient()} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          <StaffAccessProvider role="ADMIN">{element}</StaffAccessProvider>
        </QueryClientProvider>
      </trpc.Provider>,
    );
  });
  return {
    host,
    done: async () => {
      await settle(() => {
        root.unmount();
      });
      queryClient.clear();
      host.remove();
    },
  };
}

const exportLabel = (host: HTMLElement): HTMLButtonElement | null =>
  host.querySelector<HTMLButtonElement>('button[aria-label^="' + copyPt.export + '"]');

void it("the month-by-month export waits while the table still shows another year", async () => {
  const stale = await render(<MonthlyTable data={finance} stale />);
  await settle(() => {
    stale.host.querySelector<HTMLButtonElement>("button")?.click();
  });
  const button = exportLabel(stale.host);
  assert.ok(button, "the table is expanded with its export");
  assert.equal(button.disabled, true);
  await stale.done();
  const current = await render(<MonthlyTable data={finance} stale={false} />);
  await settle(() => {
    current.host.querySelector<HTMLButtonElement>("button")?.click();
  });
  assert.equal(exportLabel(current.host)?.disabled, false);
  await current.done();
});

void it("the settlement shows the amounts due to date and settled, as the former view did", async () => {
  const page = await render(<AnalyticsMetrics data={finance} />);
  const text = page.host.textContent ?? "";
  assert.match(text, new RegExp(copyPt.analyticsDueToDate + String.raw`\s*R\$\s*6\.000,00`, "u"));
  assert.match(
    text,
    new RegExp(copyPt.analyticsSettledAgainstAmountsDue + String.raw`\s*R\$\s*5\.700,00`, "u"),
  );
  await page.done();
});
