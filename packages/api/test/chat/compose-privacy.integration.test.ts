import assert from "node:assert/strict";
import { after, it } from "node:test";
import { createDbClient, db, getDatabaseUrl, type DatabaseClient } from "@lazuli/db";
import { projectFacts, validateFacts } from "../../src/agent-data/index.js";
import {
  composeStep,
  datasetStep,
  scriptedChatModel,
  textStep,
} from "../support/chat-test-support.js";
import { conversation } from "./eval/route.js";

void after(() => db.$disconnect());
const usage = { input: 10, output: 5 };
const measure = "parcela.previsto";
async function capture(database: DatabaseClient, label: string): Promise<string> {
  const model = scriptedChatModel([
    datasetStep({ groupBy: ["professor"], measures: [measure] }, usage),
    composeStep({ source: "1", order: { column: measure, direction: "desc", rank: true } }, usage),
    textStep(JSON.stringify({ text: "Veja a tabela.", show: ["2"] }), usage),
    textStep(
      JSON.stringify({ blocks: [{ type: "text", text: "Veja a tabela anterior." }] }),
      usage,
    ),
  ]);
  let reads = 0;
  const ask = conversation({
    db: database,
    modelId: "gpt-6-luna",
    createModel: () => model,
    dataset: async ({ staffUser }, input) => {
      reads++;
      const request = validateFacts({ staffUser, client: "chat" }, input)!;
      const rows = await database.$queryRaw<
        { professor: string; professor_id: string; "parcela.previsto": number }[]
      >`
 select ${label}::text as professor, gen_random_uuid()::text as professor_id,
 125::int as "parcela.previsto", gen_random_uuid()::text as nota`;
      return projectFacts(request, rows);
    },
  });
  const first = await ask("Ordene o previsto por professor.");
  assert.equal(first.answer.failed, false);
  assert.equal(first.answer.rows[0]?.rank, 1);
  assert.equal(first.record?.toolCalls[1]?.toolName, "compor");
  const last = await ask("Como vejo os detalhes?");
  assert.equal(last.answer.failed, false);
  assert.equal(reads, 1);
  assert.equal(model.doStreamCalls.length, 4);
  const requests = JSON.stringify(
    model.doStreamCalls.map(({ prompt, tools, providerOptions }) => ({
      prompt,
      tools,
      providerOptions,
    })),
  );
  assert.ok(!requests.includes(label));
  assert.match(requests, /withheld/u);
  assert.match(JSON.stringify(model.doStreamCalls.at(-1)?.prompt), /rank/u);
  return requests;
}
void it("mantém projeções idênticas na composição e no histórico entre duas bases PostgreSQL", async () => {
  // Both queries are read-only fixture projections, with no schema or account changes.
  const url = new URL(getDatabaseUrl());
  url.pathname = url.pathname === "/postgres" ? "/template1" : "/postgres";
  const other = createDbClient(url.toString());
  try {
    const first = await capture(db, "Docente sintético A");
    const second = await capture(other, "Docente sintético B");
    assert.equal(first, second);
  } finally {
    await other.$disconnect();
  }
});
