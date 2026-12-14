import { receitaAnual } from "../../src/catalog/items/receita-anual.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import { chatRequest, memoryResponder, memoryChatStore } from "../support/chat-test-support.js";
import { staff } from "../support/catalog-probes.js";
import { contextFor } from "../support/support.js";
import { anthropicStream as reply, serializedBody } from "../support/catalog-provider.js";
import { estimateChatCostUsd } from "../../src/chat/models.js";
import { configuredModel } from "../../src/chat/provider.js";
import { pickerState, readPools, readLimits } from "../../src/chat/usage-state.js";

const modelId = "claude-sonnet-5-5";
async function ask(next: (index: number) => Response): Promise<{
  requests: string[];
  stream: string;
  record: ReturnType<typeof memoryChatStore>["records"][number] | undefined;
}> {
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
const query = JSON.stringify({ pedido: { key: "receita_anual", input: {} } });
void it("uses consultar, caches instructions, renders the local reference and charges reads and writes", async (test) => {
  test.mock.method(receitaAnual, "run", () =>
    Promise.resolve({
      period: { kind: "none" },
      rows: [
        { ano: 2026, posicao: "2026-12-13", previsto: 0, recebido: 0, ate_hoje: 0, liquidado: 0 },
      ],
    }),
  );
  const { requests, stream, record } = await ask((index) =>
    index === 1
      ? reply(query, "tool_use")
      : reply(
          '{"blocks":[{"type":"table","result":"1","columns":["ano","recebido"]}]}',
          "end_turn",
        ),
  );
  assert.equal(requests.length, 2, stream);
  assert.match(requests[0] ?? "", /"cache_control":\{"type":"ephemeral"/u);
  assert.match(requests[0] ?? "", /"properties":\{"pedido":/u);
  assert.match(requests[1] ?? "", /"tool_result"/u);
  assert.match(requests[1] ?? "", /"tool_choice":\{"type":"none"/u);
  assert.doesNotMatch(requests.join("") + stream, /private-fixture-signature/u);
  assert.match(stream, /"data-blocks"/u);
  assert.ok(record);
  assert.equal(record.inputTokens, 360);
  assert.equal(estimateChatCostUsd(modelId, record), 0.001056);
  const corrected = await ask((index) => {
    if (index === 1) return reply(query, "tool_use");
    if (index === 2) return reply("Resposta sem blocos", "end_turn");
    return reply(
      '{"blocks":[{"type":"table","result":"1","columns":["ano","recebido"]}]}',
      "end_turn",
    );
  });
  assert.equal(corrected.requests.length, 3);
  assert.match(corrected.requests[2] ?? "", /um único bloco/u);
  assert.doesNotMatch(corrected.requests[2] ?? "", /Resposta sem blocos/u);
  assert.match(corrected.stream, /data-blocks/u);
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
  const { requests } = await ask((index) =>
    index === 1 ? reply(query, "tool_use") : reply("{", "end_turn"),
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
  const claude = await readLimits({ ...input, modelId }, store.settings);
  const openai = await readLimits(input, store.settings);
  assert.equal(claude.blockedBy, "month");
  assert.equal(openai.blockedBy, null);
});

void it("uses cumulative final Claude counters including zero, retaining null or absent fields", async () => {
  const final = await ask(() =>
    reply("Olá", {
      reason: "end_turn",
      usage: {
        input_tokens: 200,
        cache_creation_input_tokens: 60,
        cache_read_input_tokens: 40,
        output_tokens: 20,
      },
    }),
  );
  assert.ok(final.record);
  assert.equal(final.record.inputTokens, 300);
  assert.equal(final.record.cacheWriteTokens, 60);
  assert.equal(final.record.cachedInputTokens, 40);
  assert.equal(estimateChatCostUsd(modelId, final.record), 0.000754);
  const partial = await ask(() =>
    reply("Olá", {
      reason: "end_turn",
      usage: { cache_creation_input_tokens: 0, cache_read_input_tokens: null, output_tokens: 0 },
    }),
  );
  assert.equal(partial.record?.inputTokens, 130);
  assert.equal(partial.record?.cacheWriteTokens, 0);
  assert.equal(partial.record?.cachedInputTokens, 30);
  assert.equal(partial.record?.outputTokens, 0);
});

void it("chooses a funded default and disables every exhausted option in either direction", async () => {
  const store = memoryChatStore({ offeredModelIds: ["gpt-6-luna", modelId, "claude-opus-5-5"] });
  const now = new Date("2026-12-14T12:00:00Z");
  const staffUser = staff("SYSTEM_ADMIN");
  const context = { store, staffUser, now };
  store.runs = [{ modelId: "gpt-6-luna", costUsd: 75, staffUserId: staffUser.id, createdAt: now }];
  const first = pickerState(await readPools(context, store.settings), store.settings);
  assert.equal(first.defaultModelId, modelId);
  assert.deepEqual(first.unavailable, ["gpt-6-luna"]);
  store.settings.defaultModelId = modelId;
  store.runs = [{ modelId, costUsd: 100, staffUserId: staffUser.id, createdAt: now }];
  const second = pickerState(await readPools(context, store.settings), store.settings);
  assert.equal(second.defaultModelId, "gpt-6-luna");
  assert.deepEqual(second.unavailable, [modelId, "claude-opus-5-5"]);
});

void it("requires the Haiku flag and never redirects an explicit keyless choice", async (test) => {
  test.mock.property(process, "env", { ANTHROPIC_API_KEY: "test-only" });
  assert.equal(configuredModel("claude-haiku-5-5", false), false);
  const store = memoryChatStore({ offeredModelIds: [modelId], defaultModelId: modelId });
  const respond = memoryResponder(
    { configuredModel, createModel: () => assert.fail("unexpected fallback") },
    store,
  );
  for (const id of ["gpt-6-luna", "claude-haiku-5-5"]) {
    const response = await respond(
      contextFor(staff("SYSTEM_ADMIN")),
      chatRequest({ modelId: id, question: "Teste" }),
    );
    assert.equal(response.status, 503);
  }
  test.mock.restoreAll();
  test.mock.property(process, "env", {
    ANTHROPIC_API_KEY: "test-only",
    CHAT_HAIKU_ENABLED: "true",
  });
  assert.equal(configuredModel("claude-haiku-5-5", false), true);
});
