import assert from "node:assert/strict";
import { it } from "node:test";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import { CATALOG_ITEMS } from "../../src/catalog/registry.js";
import { CANNED, recordingReads, SEMESTERS } from "../support/catalog-reads.js";
import { catalogClient } from "../../src/catalog/client.js";
import { sessionFor } from "../support/catalog-fixtures.js";
import { runQueryTool } from "../../src/catalog/model/query.js";
import type { ItemRequest } from "../../src/catalog/definition.js";

import { receitaAnual } from "../../src/catalog/items/receita-anual.js";
import { catalogStream, serializedBody } from "../support/catalog-provider.js";
import { chatRequest, memoryResponder } from "../support/chat-test-support.js";
import { staff } from "../support/catalog-probes.js";
import { contextFor } from "../support/support.js";

async function capture(
  key: string,
  { answer = "Resumo", viewAs = "dev" }: { answer?: string; viewAs?: string } = {},
): Promise<{ requests: string[]; stream: string }> {
  const requests: string[] = [];
  const respond = memoryResponder({
    allowSimulatedProfile: true,
    createModel: (id) =>
      createChatLanguageModel(id, {
        source: { OPENAI_API_KEY: "test-only" },
        fetch: (_url, init) => {
          requests.push(serializedBody(init?.body));
          return Promise.resolve(catalogStream(requests.length === 1, { key, answer }));
        },
      }),
  });
  const context = contextFor(staff("SYSTEM_ADMIN"));
  const response = await respond(context, chatRequest({ question: "Mostre os dados.", viewAs }));
  const stream = await response.text();
  assert.match(stream, /"status":"ok"/u);
  return { requests, stream };
}

void it("sends identical provider requests whether a private filter matches or not", async (test) => {
  let previsto = 0;
  test.mock.method(receitaAnual, "run", () =>
    Promise.resolve({
      period: { kind: "none" },
      rows: [
        { ano: 2026, posicao: "2026-12-13", previsto, recebido: 0, ate_hoje: 0, liquidado: 0 },
      ],
    }),
  );
  const answer = JSON.stringify({
    blocks: [
      {
        type: "chart",
        result: "1",
        // oxlint-disable-next-line eslint-compat/id-length -- Public chart category key.
        x: "posicao",
        series: [{ column: "recebido", mark: "bar" }],
        where: [{ column: "previsto", op: "=", value: 0 }],
      },
      { type: "text", text: "Resumo" },
    ],
  });
  const matching = await capture(receitaAnual.key, { answer });
  previsto = 1;
  const missing = await capture(receitaAnual.key, { answer });
  assert.equal(matching.requests.length, 2);
  assert.equal(missing.requests.length, 2);
  assert.deepEqual(missing.requests, matching.requests);
  assert.match(matching.stream, /"type":"chart"/u);
  assert.doesNotMatch(missing.stream, /"type":"chart"/u);
  assert.match(missing.stream, /data-invalid/u);
  assert.match(missing.stream, /Resumo/u);
});

const marker = "SEMESTRE_LIVRE_384";
void it("keeps school free text out of every offered model result and provider body", async (test) => {
  const { reads } = recordingReads({
    ...CANNED,
    "dashboard.pedagogicalPeriods": () => ({
      periods: SEMESTERS.periods.map((period) => ({ ...period, period: marker })),
    }),
    "dashboard.pedagogicalRetention": () => ({
      cutoff: "2026-12-13",
      rows: [{ label: "Toda a escola", previous: marker + "previous", base: 12 }],
    }),
    "dashboard.pedagogicalDemand": () => ({
      rows: [{ label: marker, waiting: 5, unspecified: 3, ppt: 1 }],
    }),
    "dashboard.weeklyAttendance": () => [
      { className: marker, week: "2026-08-03", present: 8, marked: 11 },
    ],
    "finance.overdueList": () => ({
      rows: [
        {
          payer: { name: marker },
          beneficiaries: [{ fullName: marker }],
          dueDate: "2026-11-03",
          ledger: { overdueDays: 40, collectibleRemainingCents: 999 },
        },
      ],
    }),
  });
  const client = catalogClient(
    sessionFor("SYSTEM_ADMIN", { client: "chat", reads, items: CATALOG_ITEMS }),
  );
  const offered = client.list("model").items;
  assert.ok(offered.length > 0);
  const leaks: string[] = [];
  for (const { key } of offered) {
    const item = CATALOG_ITEMS.find((candidate) => candidate.key === key)!;
    const run = item.run;
    test.mock.method(item, "run", (request: ItemRequest) => run(request, reads));
    const { forModel, forInterface } = await runQueryTool(client, { key, input: {} });
    assert.equal(forInterface.status, "ok", key);
    if (item.period === "semester") {
      assert.ok(JSON.stringify(forInterface.period).includes(marker));
      assert.ok("period" in forModel);
      assert.deepEqual(forModel.period, {
        kind: "semester",
        start: "2026-08-01",
        end: "2026-12-20",
      });
    }
    if (key === "retencao_semestral")
      assert.equal(forInterface.rows[0]?.anterior, marker + "previous");
    const { requests } = await capture(key);
    assert.equal(requests.length, 2, key);
    if (JSON.stringify(forModel).includes(marker)) leaks.push(key + " model");
    if (requests.some((body) => body.includes(marker))) leaks.push(key + " HTTP");
  }
  assert.deepEqual(leaks, []);
});

void it("keeps semester labels local for empty Secretary queries", async (test) => {
  const { reads } = recordingReads({
    "dashboard.pedagogicalPeriods": () => ({
      periods: [{ ...SEMESTERS.periods[0], period: marker }],
    }),
    "dashboard.pedagogicalIndicators": () => ({ groups: [] }),
    "dashboard.pedagogicalDemand": () => ({ rows: [] }),
  });
  for (const key of ["indicadores_pedagogicos", "demanda_por_estagio"]) {
    const item = CATALOG_ITEMS.find((candidate) => candidate.key === key)!;
    const run = item.run;
    test.mock.method(item, "run", (request: ItemRequest) => run(request, reads));
    const { stream, requests } = await capture(key, { answer: "Sem dados.", viewAs: "operations" });
    assert.ok(stream.includes(marker));
    assert.equal(requests.length, 2);
    assert.ok(requests[1]?.includes("2026-08-01"));
    assert.ok(!requests.some((body) => body.includes(marker)));
  }
});
