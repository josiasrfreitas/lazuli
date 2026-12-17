import assert from "node:assert/strict";
import { after, beforeEach, it } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { JSDOM } from "jsdom";
import { act, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Install the document before React DOM chooses its browser effects.
const { window } = new JSDOM("<body></body>", {
  pretendToBeVisual: true,
  url: "http://lazuli.test/",
});
Object.assign(globalThis, {
  window,
  self: window,
  document: window.document,
  location: window.location,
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
const { BlockGrid } = await import("../../src/features/analytics/blocks/block.js");
const { useCategoriesBlock } =
  await import("../../src/features/analytics/blocks/balance-blocks.js");
const { useUpcomingBlock } = await import("../../src/features/analytics/blocks/upcoming-block.js");
const { StudentsSection } = await import("../../src/features/analytics/blocks/people-sections.js");
const { ModuleLoading } = await import("../../src/features/analytics/module-loading.js");
const { ANALYTICS_MODULES } = await import("../../src/features/analytics/modules.js");
const { createTRPCClient, trpc } = await import("../../src/lib/trpc.js");

function render(client: QueryClient, body: ReactElement): string {
  return renderToStaticMarkup(
    <trpc.Provider client={createTRPCClient()} queryClient={client}>
      <QueryClientProvider client={client}>{body}</QueryClientProvider>
    </trpc.Provider>,
  );
}
const count = (html: string, pattern: RegExp): number => [...html.matchAll(pattern)].length;

void it("draws each section in the shape of its own blocks, with one announcement", () => {
  for (const module of ANALYTICS_MODULES) {
    const html = render(new QueryClient(), <ModuleLoading module={module} />);
    assert.equal(count(html, /role="status"/gu), 1, module);
    assert.ok(count(html, /<h2|<h3/gu) > 0, module);
    assert.doesNotMatch(html, /R\$|Tentar de novo/u);
  }
});

void it("shows no amount, not even its shape, to who may not read expenses", () => {
  const html = render(new QueryClient(), <ModuleLoading module="financeiro" />);
  assert.doesNotMatch(html, /Resultado|Despesas/u);
  assert.match(html, /Quem mais deve/u);
});

void it("keeps the other blocks in place when one read fails, with its own retry", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false } },
  });
  const queryKey = getQueryKey(trpc.dashboard.reenrollment, undefined, "query");
  await assert.rejects(
    client.fetchQuery({ queryKey, queryFn: () => Promise.reject(new Error("fixture")) }),
    /fixture/u,
  );
  const html = render(client, <StudentsSection />);
  const waiting = render(new QueryClient(), <StudentsSection />);
  assert.equal(count(html, /Tentar de novo/gu), 1);
  assert.equal(count(html, /role="status"/gu), 1);
  assert.equal(count(html, /<h2|<h3/gu), count(waiting, /<h2|<h3/gu));
  assert.match(html, /Alunos por faixa etária|Idades/u);
  client.clear();
});

void it("keeps the forecast and the reasons for leaving apart when either one fails", async () => {
  const semester = { id: "now", period: "2026.2", previous: null, start: "", end: "" };
  const next = { id: "next", period: "2027.1", start: "2027-01-16" };
  const counts = { base: 9, staying: 9, leaving: 0, undecided: 0, entrants: 0 };
  const reads = {
    forecast: getQueryKey(trpc.dashboard.continuityForecast, undefined, "query"),
    reasons: getQueryKey(trpc.dashboard.exitReasons, undefined, "query"),
  };
  const drawn = async (failing: keyof typeof reads): Promise<string> => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, retryOnMount: false } },
    });
    client.setQueryData(getQueryKey(trpc.dashboard.pedagogicalPeriods, undefined, "query"), {
      today: "2026-12-17",
      periods: [semester],
    });
    client.setQueryData(reads.forecast, { current: semester, next, counts });
    client.setQueryData(reads.reasons, {
      semesterId: "next",
      leaving: { total: 1, reasons: [{ reason: "FINANCIAL", students: 1 }] },
      atRisk: { total: 0, reasons: [] },
    });
    client.removeQueries({ queryKey: reads[failing] });
    await assert.rejects(
      client.fetchQuery({
        queryKey: reads[failing],
        queryFn: () => Promise.reject(new Error("fixture")),
      }),
      /fixture/u,
    );
    const html = render(client, <StudentsSection />);
    client.clear();
    assert.equal(count(html, /Tentar de novo/gu), 1, failing);
    return html;
  };
  const withoutForecast = await drawn("forecast");
  assert.match(withoutForecast, /Financeiro/u);
  assert.doesNotMatch(withoutForecast, /Continuam/u);
  const withoutReasons = await drawn("reasons");
  assert.match(withoutReasons, /Continuam/u);
  assert.doesNotMatch(withoutReasons, /Financeiro/u);
});

type Answer = object | "fails";
/** The reads still waiting, by procedure and by what the address says: answered one at a time. */
const waiting: { url: string; answer: (value: Answer) => void }[] = [];
beforeEach((context) => {
  waiting.length = 0;
  if (!("mock" in context)) return;
  context.mock.method(
    globalThis,
    "fetch",
    (url: string) =>
      new Promise<Response>((resolve) => {
        waiting.push({
          url: decodeURIComponent(url),
          answer: (value) => {
            resolve(
              value === "fails"
                ? Response.json(
                    { error: { json: { message: "fixture", code: -32_603, data: {} } } },
                    { status: 500 },
                  )
                : Response.json({ result: { data: { json: value } } }),
            );
          },
        });
      }),
  );
});

async function answer(parts: readonly string[], value: Answer): Promise<void> {
  const index = waiting.findIndex(({ url }) => parts.every((part) => url.includes(part)));
  assert.notEqual(index, -1, parts.join(" "));
  const [read] = waiting.splice(index, 1);
  await act(async () => {
    read?.answer(value);
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  });
}

async function mount(body: ReactElement): Promise<{
  host: HTMLElement;
  show: (next: ReactElement) => Promise<void>;
  unmount: () => Promise<void>;
}> {
  const host = document.createElement("div");
  document.body.append(host);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const client = createTRPCClient();
  const root = createRoot(host);
  const show = async (next: ReactElement): Promise<void> => {
    await act(async () => {
      root.render(
        <trpc.Provider client={client} queryClient={queryClient}>
          <QueryClientProvider client={queryClient}>{next}</QueryClientProvider>
        </trpc.Provider>,
      );
      await Promise.resolve();
    });
  };
  await show(body);
  return {
    host,
    show,
    unmount: async () => {
      await act(async () => {
        root.unmount();
        await Promise.resolve();
      });
      queryClient.clear();
      host.remove();
    },
  };
}
async function retry(host: HTMLElement): Promise<void> {
  const button = [...host.querySelectorAll("button")].find((item) =>
    item.textContent.includes("Tentar de novo"),
  );
  assert.ok(button);
  await act(async () => {
    button.click();
    await Promise.resolve();
  });
}

const YEAR = { from: "2026-01", to: "2026-12" };
const TWO_YEARS = { from: "2025-01", to: "2026-12" };
const category = (dueCents: number): object[] => [{ category: "Aluguel", dueCents }];
const supplier = (name: string): object[] => [
  { category: "Aluguel", supplier: name, dueCents: 100 },
];
function CategoriesBlock({ range }: { range: typeof YEAR }): ReactElement {
  return <BlockGrid rows={[{ blocks: [useCategoriesBlock(range, true)] }]} />;
}
const supplierLink = (host: HTMLElement): string | null | undefined =>
  host.querySelector('a[href*="fornecedor="]')?.getAttribute("href");

void it("keeps a block of two reads on one whole period, whatever the order of the answers", async () => {
  const { host, show, unmount } = await mount(<CategoriesBlock range={YEAR} />);
  await answer(["expenseCategories", "2026-01"], category(1000));
  assert.doesNotMatch(host.innerHTML, /fornecedor=/u);
  await answer(["largestExpenses", "2026-01"], supplier("Ano"));
  const before = supplierLink(host);
  assert.match(before ?? "", /2026-01/u);

  await show(<CategoriesBlock range={TWO_YEARS} />);
  await answer(["expenseCategories", "2025-01"], category(5000));
  // Half of the new period is here: the block is still the one before, dimmed and not clickable.
  assert.equal(supplierLink(host), before);
  assert.equal(host.querySelector("section")?.dataset["busy"], "true");
  for (const link of host.querySelectorAll("a")) assert.ok(link.closest("[inert]"));

  await answer(["largestExpenses", "2025-01"], supplier("Dois anos"));
  assert.equal(host.querySelector("section")?.dataset["busy"], "false");
  assert.match(supplierLink(host) ?? "", /2025-01.*Dois/u);
  assert.equal(host.querySelector("[inert]"), null);
  await unmount();
});

void it("says that the suppliers failed, with a retry of their own", async () => {
  const { host, unmount } = await mount(<CategoriesBlock range={YEAR} />);
  await answer(["largestExpenses"], "fails");
  await answer(["expenseCategories"], category(1000));
  assert.match(host.textContent, /Aluguel/u);
  assert.match(host.textContent, /Não foi possível carregar os fornecedores/u);
  await retry(host);
  assert.ok(waiting.every(({ url }) => !url.includes("expenseCategories")));
  assert.match(host.textContent, /Aluguel/u);
  await answer(["largestExpenses"], supplier("Imobiliária"));
  assert.match(host.textContent, /Imobiliária/u);
  assert.doesNotMatch(host.textContent, /Não foi possível/u);
  await unmount();
});

function UpcomingBlock(): ReactElement {
  return <BlockGrid rows={[{ blocks: [useUpcomingBlock(true)] }]} />;
}
const windowsOf = (receivableCents: number): object => ({
  today: "2026-12-15",
  days7: { receivableCents, payableCents: 0 },
  days30: { receivableCents, payableCents: 0 },
});

void it("never takes a failed read of the late bills for nothing late", async () => {
  const { host, unmount } = await mount(<UpcomingBlock />);
  await answer(["finance.upcoming"], windowsOf(0));
  assert.equal(host.querySelector("section")?.getAttribute("aria-busy"), "true");
  await answer(["payablesPosition"], "fails");
  assert.match(host.textContent, /Não foi possível carregar estes dados/u);
  await retry(host);
  await answer(["payablesPosition"], [{ band: "1–30 dias em atraso", openCents: 900 }]);
  assert.match(host.textContent, /Atrasadas/u);
  await unmount();
});

void it("keeps what is to come in when only the late bills failed", async () => {
  const { host, unmount } = await mount(<UpcomingBlock />);
  await answer(["finance.upcoming"], windowsOf(5000));
  await answer(["payablesPosition"], "fails");
  assert.match(host.textContent, /A receber em 30 dias/u);
  assert.match(host.textContent, /Não foi possível carregar as contas atrasadas/u);
  await unmount();
});
