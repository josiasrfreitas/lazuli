import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { createTRPCClient, trpc } from "../../src/lib/trpc.js";
import {
  CatalogExportButton,
  runCatalogExport,
  type CatalogExportRequest,
} from "../../src/components/catalog-export-button.js";
import {
  CatalogExportAction,
  type CatalogExportState,
} from "../../src/components/catalog-export-action.js";

const request = {
  key: "receita_mensal",
  input: { groupBy: ["mes"] },
  title: "Receita mensal",
  chart: { category: "mes", series: [{ column: "total", kind: "bar" }] },
} satisfies CatalogExportRequest;
const POLL_MS = 1500;
function render(status: string): string {
  const cache = new QueryClient();
  cache.setQueryData(
    [
      ["catalog", "exportAccess"],
      { type: "query", input: { key: request.key, input: request.input } },
    ],
    { status },
  );
  try {
    return renderToStaticMarkup(
      <trpc.Provider client={createTRPCClient()} queryClient={cache}>
        <QueryClientProvider client={cache}>
          <CatalogExportButton request={request} />
        </QueryClientProvider>
      </trpc.Provider>,
    );
  } finally {
    cache.clear();
  }
}
void test("shows Baixar planilha only with export access for this item and input", () => {
  assert.equal(render("denied"), "");
  assert.equal(render("invalid"), "");
  assert.match(render("allowed"), /aria-label="Baixar planilha — Receita mensal"/u);
});

type Client = Parameters<typeof runCatalogExport>[0];
function fixture(query: Client["reports"]["tableExportStatus"]["query"]): {
  controller: AbortController;
  states: CatalogExportState[];
  client: Client;
  html: () => string;
  start: () => Promise<void>;
} {
  const controller = new AbortController();
  const states: CatalogExportState[] = [];
  const client: Client = {
    catalog: {
      requestExport: {
        mutate: (input, { signal }) => {
          assert.deepEqual(input, request);
          assert.equal(signal, controller.signal);
          return Promise.resolve({ id: "sheet" });
        },
      },
    },
    reports: { tableExportStatus: { query } },
  };
  function update(state: CatalogExportState): void {
    states.push(state);
  }
  function html(): string {
    const state = states.at(-1) ?? "idle";
    return renderToStaticMarkup(
      <CatalogExportAction
        title={request.title}
        state={state}
        download={() => controller.abort()}
      />,
    );
  }
  return {
    controller,
    states,
    client,
    html,
    start: () => runCatalogExport(client, { request, signal: controller.signal, update }),
  };
}

void test("requests the block, polls every 1500 ms and downloads the ready workbook once", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let polls = 0;
  const view = fixture(({ id }, { signal }) => {
    assert.equal(id, "sheet");
    assert.equal(signal, view.controller.signal);
    polls++;
    return Promise.resolve(polls === 1 ? "running" : "ready");
  });
  const fetchFile = context.mock.method(globalThis, "fetch", () =>
    Promise.resolve(new Response("xlsx")),
  );
  const link = { click: context.mock.fn(), download: "", href: "" };
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { createElement: () => link },
  });
  context.after(() => {
    Reflect.deleteProperty(globalThis, "document");
    URL.revokeObjectURL(link.href);
  });
  const pending = view.start();
  assert.match(view.html(), /Solicitando…/u);
  await setImmediate();
  assert.match(view.html(), /Gerando…/u);
  assert.match(view.html(), /aria-busy="true"/u);
  context.mock.timers.tick(POLL_MS - 1);
  await setImmediate();
  assert.equal(polls, 1);
  context.mock.timers.tick(1);
  await pending;
  assert.deepEqual(view.states, ["requesting", "generating", "ready"]);
  assert.match(view.html(), /Planilha pronta/u);
  assert.equal(fetchFile.mock.calls[0]?.arguments[0], "/api/table-exports/sheet");
  assert.equal(link.click.mock.callCount(), 1);
  assert.equal(link.download, "Lazuli - Receita mensal.xlsx");
});

void test("aborting on unmount clears the pending poll", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const query = context.mock.fn(() => Promise.resolve("queued" as const));
  const view = fixture(query);
  const pending = view.start();
  await setImmediate();
  view.controller.abort();
  await pending;
  context.mock.timers.tick(POLL_MS);
  assert.equal(query.mock.callCount(), 1);
  assert.deepEqual(view.states, ["requesting", "generating"]);
});

void test("shows generation failure and offers a new request", async () => {
  const view = fixture(() => Promise.resolve("failed"));
  await view.start();
  assert.equal(view.states.at(-1), "failed");
  assert.match(view.html(), /Tentar de novo/u);
  assert.match(view.html(), /Não foi possível exportar/u);
  await view.start();
  assert.equal(view.states.filter((state) => state === "requesting").length, 2);
});

for (const [code, state, message] of [
  ["FORBIDDEN", "refused", /Você não tem permissão/u],
  ["TOO_MANY_REQUESTS", "too-many-requests", /Aguarde a conclusão/u],
] as const) {
  void test("explains " + code + " without polling", async () => {
    const view = fixture(() => Promise.resolve("failed"));
    view.client.catalog.requestExport.mutate = () => {
      return Promise.reject(Object.assign(new Error("Request refused"), { data: { code } }));
    };
    await view.start();
    assert.deepEqual(view.states, ["requesting", state]);
    assert.match(view.html(), /role="alert"/u);
    assert.match(view.html(), message);
  });
}
void test("explains a permission loss at download after ready status", async (context) => {
  context.mock.method(globalThis, "fetch", () =>
    Promise.resolve(new Response(null, { status: 403 })),
  );
  const view = fixture(() => Promise.resolve("ready"));
  await view.start();
  assert.equal(view.states.at(-1), "refused");
  assert.match(view.html(), /Sem permissão/u);
});
