import assert from "node:assert/strict";
import { it } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { StudentsSection } from "../../src/features/analytics/blocks/people-sections.js";
import { ModuleLoading } from "../../src/features/analytics/module-loading.js";
import { ANALYTICS_MODULES } from "../../src/features/analytics/modules.js";
import { createTRPCClient, trpc } from "../../src/lib/trpc.js";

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
