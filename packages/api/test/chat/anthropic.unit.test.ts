import { receitaAnual } from "../../src/catalog/items/receita-anual.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import { chatRequest, memoryResponder, memoryChatStore } from "../support/chat-test-support.js";
import { staff } from "../support/catalog-probes.js";
import { contextFor } from "../support/support.js";
import { serializedBody } from "../support/catalog-provider.js";
import { estimateChatCostUsd } from "../../src/chat/models.js";
import { readLimits } from "../../src/chat/usage-state.js";

const modelId = "claude-sonnet-5-5";
function reply(text: string, reason: string) {
  const tool = reason === "tool_use";
  const events = [
    {
      type: "message_start",
      message: {
        usage: {
          input_tokens: 100,
          cache_creation_input_tokens: 50,
          cache_read_input_tokens: 30,
          output_tokens: 1,
        },
      },
    },
    {
      type: "content_block_start",
      index: 0,
      content_block: tool
        ? { type: "tool_use", name: "consultar", id: "tool_1", input: {} }
        : { type: "text", text: "" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: tool ? { type: "input_json_delta", partial_json: text } : { type: "text_delta", text },
    },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: reason }, usage: { output_tokens: 20 } },
    { type: "message_stop" },
  ];
  return new Response(
    events
      .map((event) => "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n")
      .join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}
async function ask(next: (index: number) => Response) {
  const requests: string[] = [];
  const store = memoryChatStore();
  const respond = memoryResponder(
    {
      createModel: (id) =>
        createChatLanguageModel(id, {
          source: { ANTHROPIC_API_KEY: "test-only" },
          fetch: (_url, init) => {
            requests.push(serializedBody(init?.body));
            return Promise.resolve(next(requests.length));
          },
        }),
    },
    store,
  );
  const response = await respond(
    contextFor(staff("SYSTEM_ADMIN")),
    chatRequest({ modelId, question: "Qual a receita anual?" }),
  );
  const stream = await response.text();
  return { requests, stream, record: store.records[0] };
}
const query = JSON.stringify({ key: "receita_anual", input: {} });
void it("uses consultar, caches instructions, renders the local reference and charges reads and writes", async (test) => {
  test.mock.method(receitaAnual, "run", () =>
    Promise.resolve({
      period: { kind: "none" },
      rows: [
        { ano: 2026, posicao: "2026-12-13", previsto: 0, recebido: 0, ate_hoje: 0, liquidado: 0 },
      ],
    }),
  );
  const { requests, stream, record } = await ask((i) =>
    i === 1
      ? reply(query, "tool_use")
      : reply(
          '{"blocks":[{"type":"table","result":"1","columns":["ano","recebido"]}]}',
          "end_turn",
        ),
  );
  assert.equal(requests.length, 2, stream);
  assert.match(requests[0] ?? "", /"cache_control":\{"type":"ephemeral"/u);
  assert.match(requests[1] ?? "", /"tool_result"/u);
  assert.match(stream, /"data-blocks"/u);
  assert.ok(record);
  assert.equal(record.inputTokens, 360);
  assert.equal(estimateChatCostUsd(modelId, record), 0.001056);
});
void it("does not retry refusals or oversized arguments", async () => {
  for (const response of [
    reply("", "refusal"),
    reply("x".repeat(2049), "tool_use"),
    new Response(null, { status: 500 }),
  ]) {
    const { requests, record } = await ask(() => response);
    assert.equal(requests.length, 1);
    assert.equal(record?.toolCalls.length, 0);
  }
});
void it("bounds invalid answer repair at three requests", async () => {
  const { requests } = await ask((i) =>
    i === 1 ? reply(query, "tool_use") : reply("{", "end_turn"),
  );
  assert.equal(requests.length, 3);
});
void it("isolates provider reservations and refuses missing keys", async () => {
  assert.equal(createChatLanguageModel(modelId, { source: { OPENAI_API_KEY: "test-only" } }), null);
  const store = memoryChatStore();
  const now = new Date("2026-12-14T12:00:00Z");
  const staffUser = staff("SYSTEM_ADMIN");
  store.runs.push({ createdAt: now, staffUserId: staffUser.id, costUsd: 100, modelId });
  const input = { store, now, staffUser };
  assert.equal((await readLimits(input, store.settings, modelId)).blockedBy, "month");
  assert.equal((await readLimits(input, store.settings)).blockedBy, null);
});
