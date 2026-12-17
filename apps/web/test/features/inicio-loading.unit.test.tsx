import assert from "node:assert/strict";
import { it } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import type { StaffRole } from "@lazuli/auth/roles";
import type { ReactElement } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { createTRPCClient, trpc } from "../../src/lib/trpc.js";
import { Landing } from "../../src/features/inicio/home/landing.js";
import { KeyNumbers } from "../../src/features/inicio/home/home-parts.js";
import { PendingContent } from "../../src/features/inicio/pending-panel.js";

function provided(client: QueryClient, body: ReactElement): ReactElement {
  return (
    <trpc.Provider client={createTRPCClient()} queryClient={client}>
      <QueryClientProvider client={client}>{body}</QueryClientProvider>
    </trpc.Provider>
  );
}

function render(client: QueryClient, body: ReactElement): string {
  return renderToStaticMarkup(provided(client, body));
}

function home(
  role: StaffRole,
  { mayUseChat, lapis = false }: { mayUseChat: boolean; lapis?: boolean },
): ReactElement {
  return (
    <Landing
      arriving={false}
      person={{
        mayUseChat,
        lapis,
        subjects: ["lista_turmas", "lista_parcelas"],
        personId: "fixture",
        name: "Teste",
        role,
        today: "2026-12-14",
        todayLabel: "Hoje",
      }}
    />
  );
}

async function served(role: StaffRole, lapis = false): Promise<string> {
  const client = new QueryClient();
  const stream = await renderToReadableStream(
    provided(client, home(role, { mayUseChat: true, lapis })),
  );
  await stream.allReady;
  const html = await new Response(stream).text();
  client.clear();
  return html;
}

function landing(role: StaffRole): string {
  const client = new QueryClient();
  const html = render(client, home(role, { mayUseChat: false }));
  client.clear();
  return html;
}

void it("keeps the place of the conversation and the overview, unseen, until the server confirms the chat", async () => {
  const html = await served("SYSTEM_ADMIN");
  const views = [...html.matchAll(/data-slot="segmented-control-item"[^>]*>(.*?)<\/button>/gu)].map(
    (match) => match[1]?.replaceAll(/<[^>]*>/gu, ""),
  );
  assert.deepEqual(views, ["Conversa", "Visão geral"]);
  // The place is kept, but nothing shows until the server says there is a chat.
  assert.match(
    html,
    /class="[^"]*invisible[^"]*"[^>]*data-slot="segmented-control"|data-slot="segmented-control"[^>]*class="[^"]*invisible/u,
  );
  assert.doesNotMatch(html, /painel=1|Resumo do dia/u);
  assert.match(html, /Pendências/u);
});

void it("opens the conversation in place while the server decides about the chat", async () => {
  const html = await served("SYSTEM_ADMIN");
  assert.match(html, /<h2[^>]*>.*Teste/u);
  const field = /<textarea[^>]*>/u.exec(html)?.[0];
  assert.ok(field);
  assert.doesNotMatch(field, /\s(disabled|readonly)=/iu);
  assert.doesNotMatch(html, /inert/u);
  // The suggestions hold their own words, unseen, so they do not change size when they appear.
  assert.match(
    html,
    /<button[^>]*data-waiting="true"[^>]*disabled|<button[^>]*disabled[^>]*data-waiting="true"/u,
  );
  assert.match(html, /data-model-loading/u);
});

void it("opens the conversation for pessoas escolhidas while status loads", async () => {
  for (const role of ["ADMIN", "COORDINATOR", "SECRETARY"] as const) {
    const html = await served(role);
    assert.match(html, /Conversa/u);
    assert.match(html, /Visão geral/u);
    assert.match(html, /<textarea/u);
  }
});

void it("opens on Lápis, never on the other chat first, for who has it switched on", async () => {
  const html = await served("ADMIN", true);
  assert.match(html, /Sou o Lápis/u);
  assert.doesNotMatch(html, /data-model-loading|data-waiting/u);
  const field = /<textarea[^>]*>/u.exec(html)?.[0];
  assert.ok(field);
  // One can write while the server decides, but the examples wait for it.
  assert.doesNotMatch(field, /\s(disabled|readonly)=/iu);
  assert.match(html, /<button[^>]*disabled[^>]*>Quem está com mensalidade atrasada/u);
  assert.doesNotMatch(await served("ADMIN"), /Lápis/u);
});

void it("shows no view selector to who has no chat", () => {
  for (const role of ["ADMIN", "COORDINATOR", "SECRETARY"] as const) {
    const html = landing(role);
    assert.doesNotMatch(html, /<textarea|segmented-control|Conversa|Resumo do dia|painel=1/u);
    assert.match(html, /Pendências/u);
  }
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
    client.dashboard.reenrollment.query(),
    client.finance.moneySeries.query({ months: 12 }),
    client.classes.openSeats.query({ semesterId: "fixture" }),
  ]);
  assert.deepEqual(requests.toSorted(), [
    "/api/trpc/chat.models",
    "/api/trpc/chat.myUsage",
    "/api/trpc/chat.status",
    "/api/trpc/classes.openSeats",
    "/api/trpc/dashboard.pendingWork",
    "/api/trpc/dashboard.reenrollment",
    "/api/trpc/finance.moneySeries",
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
