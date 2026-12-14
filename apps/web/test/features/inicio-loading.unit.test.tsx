import assert from "node:assert/strict";
import { it } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTRPCClient, trpc } from "../../src/lib/trpc.js";
import { Landing } from "../../src/features/inicio/home/landing.js";
import { KeyNumbers } from "../../src/features/inicio/home/home-parts.js";
import { PendingContent } from "../../src/features/inicio/pending-panel.js";

function render(client: QueryClient, body: ReactElement): string {
  return renderToStaticMarkup(
    <trpc.Provider client={createTRPCClient()} queryClient={client}>
      <QueryClientProvider client={client}>{body}</QueryClientProvider>
    </trpc.Provider>,
  );
}

void it("shows navigation and pending controls before chat queries settle", () => {
  const client = new QueryClient();
  const html = render(
    client,
    <Landing
      arriving={false}
      person={{
        personId: "fixture",
        name: "Teste",
        role: "SYSTEM_ADMIN",
        today: "2026-12-14",
        todayLabel: "Hoje",
      }}
    />,
  );
  assert.match(html, /href="\/\?painel=1"/u);
  assert.match(html, /Pendências/u);
  client.clear();
});

void it("shows active students and a retry for a failed semester lookup", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false } },
  });
  await assert.rejects(
    client.fetchQuery({
      queryKey: getQueryKey(trpc.dashboard.pedagogicalPeriods, undefined, "query"),
      queryFn: () => Promise.reject(new Error("fixture")),
    }),
    /fixture/u,
  );
  const html = render(
    client,
    <KeyNumbers
      context={{ today: "2026-12-14", period: { semester: null, year: 2026 } }}
      pending={{ status: "loading" }}
    />,
  );
  assert.match(html, /Alunos ativos/u);
  assert.match(html, /Semestre/u);
  assert.match(html, /Tentar novamente/u);
  client.clear();
});

void it("names an unavailable group instead of claiming that all queues are empty", () => {
  const html = render(
    new QueryClient(),
    <PendingContent
      state={{
        status: "ready",
        groups: [],
        attention: false,
        total: 0,
        warning: { labels: ["Turmas em risco"], retry: () => {} },
      }}
    />,
  );
  assert.match(html, /Turmas em risco/u);
  assert.match(html, /Tentar novamente/u);
});

void it("keeps chat and queues in independent HTTP responses", async (context) => {
  const requests: string[] = [];
  context.mock.method(globalThis, "fetch", (input: string) => {
    requests.push(String(input).split("?")[0] ?? "");
    return Promise.resolve(Response.json({ result: { data: { json: null } } }));
  });
  const client = createTRPCClient();
  await Promise.allSettled([
    client.chat.status.query(),
    client.chat.models.query(),
    client.chat.myUsage.query(),
    client.dashboard.pendingWork.query(),
  ]);
  assert.deepEqual(requests.toSorted(), [
    "/api/trpc/chat.models",
    "/api/trpc/chat.myUsage",
    "/api/trpc/chat.status",
    "/api/trpc/dashboard.pendingWork",
  ]);
});

void it("reports indicators and demand separately while retaining the active population", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false } },
  });
  const periodId = "fixture";
  client.setQueryData(getQueryKey(trpc.dashboard.pedagogicalPeriods, undefined, "query"), {
    periods: [{ id: periodId, period: "2026.2" }],
  });
  client.setQueryData(getQueryKey(trpc.dashboard.activeStudentCount, undefined, "query"), 232);
  const failed = [
    getQueryKey(trpc.dashboard.pedagogicalIndicators, { periodId, group: "age" }, "query"),
    getQueryKey(trpc.dashboard.pedagogicalDemand, { periodId }, "query"),
  ];
  for (const queryKey of failed)
    await assert.rejects(
      client.fetchQuery({ queryKey, queryFn: () => Promise.reject(new Error("fixture")) }),
      /fixture/u,
    );
  const html = render(
    client,
    <KeyNumbers
      context={{ today: "2026-12-14", period: { semester: null, year: 2026 } }}
      pending={{ status: "loading" }}
    />,
  );
  assert.match(html, /<strong>Indicadores<\/strong>/u);
  assert.match(html, /<strong>Aguardando turma regular<\/strong>/u);
  assert.equal(html.match(/Tentar novamente/gu)?.length, 2);
  assert.match(html, /Alunos ativos<\/dt><dd[^>]*>232/u);
  client.clear();
});
