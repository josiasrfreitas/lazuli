import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { createReservedAssistantModel } from "@lazuli/integrations/chat-model";
import { generateText, streamText } from "ai";
import { failureDetails } from "../../src/assistant/diagnostics.js";
import { labReserve } from "../../src/assistant/lab-budget.js";
import { meter } from "../../src/assistant/meter.js";
import { serializedBody, catalogStream } from "../support/catalog-provider.js";

const luna = "gpt-6-luna";
void it("counts outstanding reservations, settles once and refuses an overrun", async (context) => {
  const dir = mkdtempSync(path.join(tmpdir(), "assistant-budget-"));
  context.after(() => rmSync(dir, { force: true, recursive: true }));
  const file = path.join(dir, "budget.db");
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE usage(id INTEGER PRIMARY KEY, name TEXT, reserved REAL, actual REAL)");
  db.close();
  const reserve = labReserve(file);
  const settle = await reserve(12);
  await assert.rejects(async () => reserve(4), /Limite/);
  const usage = { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, reasoningTokens: 0 };
  await settle(2, usage);
  await settle(0, usage);
  await reserve(13);
  await assert.rejects(async () => reserve(1), /Limite/);
});
void it("requires a reservation before the wire and charges the reported token mix", async (context) => {
  const sequence: string[] = [];
  const { beforeSend, finish } = meter(luna, (ceiling) => {
    assert.ok(ceiling > 0);
    sequence.push("reserve");
    return Promise.resolve((cost) => {
      assert.ok(cost > 0 && cost < ceiling);
      sequence.push("settle");
      return Promise.resolve();
    });
  });
  const send: typeof fetch = (_url, init) => {
    const body = serializedBody(init?.body);
    assert.match(body, /"store":false/);
    sequence.push("send");
    return Promise.resolve(
      Response.json({
        id: "resp_1",
        created_at: 1,
        model: luna,
        status: "completed",
        output: [
          {
            type: "message",
            role: "assistant",
            id: "msg",
            content: [{ type: "output_text", text: "ok", annotations: [] }],
          },
        ],
        usage: { input_tokens: 100, output_tokens: 10 },
      }),
    );
  };
  context.mock.method(globalThis, "fetch", send);
  const run = (before: typeof beforeSend): Promise<string> =>
    generateText({
      model: createReservedAssistantModel(luna, {
        shareTraffic: false,
        source: { OPENAI_API_KEY: "offline" },
        beforeSend: before,
      }),
      prompt: "Olá",
      maxRetries: 0,
      providerOptions: { openai: { store: false } },
      onStepEnd: (step) => finish(step.usage),
    }).then((result) => result.text);
  await assert.rejects(
    run(() => Promise.reject(new Error("blocked"))),
    /blocked/,
  );
  assert.deepEqual(sequence, []);
  assert.equal(await run(beforeSend), "ok");
  assert.deepEqual(sequence, ["reserve", "send", "settle"]);
});
void it("releases a reservation when cancelled between reservation and dispatch", async (context) => {
  const controller = new AbortController();
  const charges: number[] = [];
  const accounting = meter(luna, () => {
    controller.abort();
    return Promise.resolve((cost) => {
      charges.push(cost);
      return Promise.resolve();
    });
  });
  const network = context.mock.method(globalThis, "fetch", () =>
    Promise.reject(new Error("unexpected send")),
  );
  const model = createReservedAssistantModel(luna, {
    shareTraffic: false,
    source: { OPENAI_API_KEY: "offline" },
    beforeSend: accounting.beforeSend,
  });
  await assert.rejects(
    generateText({ model, prompt: "Olá", maxRetries: 0, abortSignal: controller.signal }),
    { name: "AbortError" },
  );
  assert.equal(network.mock.callCount(), 0);
  assert.deepEqual(charges, [0]);
});
void it("counts an unreported send exactly once even if shutdown runs twice", async () => {
  let ceiling = 0;
  const charges: number[] = [];
  const accounting = meter(luna, (amount) => {
    ceiling = amount;
    return Promise.resolve((cost) => {
      charges.push(cost);
      return Promise.resolve();
    });
  });
  const dispatch = await accounting.beforeSend(1000);
  dispatch.sent();
  await accounting.close();
  await accounting.close();
  assert.ok(ceiling > 0);
  assert.deepEqual(charges, [ceiling]);
});

void it("bounds each assistant stream separately across eleven requests", async (context) => {
  let size = 600_000;
  const send: typeof fetch = async () => {
    const body = await catalogStream(false, { answer: "ok" }).text();
    return new Response(":" + "x".repeat(size) + "\n\n" + body, {
      headers: { "content-type": "text/event-stream" },
    });
  };
  context.mock.method(globalThis, "fetch", send);
  const counts: number[] = [];
  const model = createReservedAssistantModel(luna, {
    source: { OPENAI_API_KEY: "offline" },
    shareTraffic: false,
    beforeSend: (tokens) => {
      counts.push(tokens);
      return Promise.resolve({ sent: () => null, release: () => Promise.resolve() });
    },
  });
  const read = async (): Promise<string> => {
    const response = streamText({ model, prompt: "Teste", maxRetries: 0, onError: () => null });
    for await (const part of response.fullStream) if (part.type === "error") throw part.error;
    return response.text;
  };
  for (let index = 0; index < 11; index++) assert.equal(await read(), "ok");
  assert.equal(counts.length, 11);
  assert.equal(new Set(counts).size, 1);
  size = 4_194_305;
  await assert.rejects(
    read,
    (error: Error) =>
      failureDetails(error, { step: 1, startedAt: performance.now() }).cause === "response_limit",
  );
});

void it("reports oversized assistant input before reservation without logging the request", async () => {
  let reserved = false;
  const model = createReservedAssistantModel(luna, {
    source: { OPENAI_API_KEY: "offline" },
    shareTraffic: false,
    beforeSend: () => {
      reserved = true;
      return Promise.reject(new Error("unexpected reservation"));
    },
  });
  const startedAt = performance.now();
  await assert.rejects(
    Promise.resolve(
      model.doStream({
        prompt: [{ role: "user", content: [{ type: "text", text: "private".repeat(20_000) }] }],
      }),
    ),
    (error: Error) => failureDetails(error, { step: 1, startedAt }).cause === "input_limit",
  );
  assert.equal(reserved, false);
});
