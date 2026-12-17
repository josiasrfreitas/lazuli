import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { createReservedAssistantModel } from "@lazuli/integrations/chat-model";
import { generateText } from "ai";
import { labReserve } from "../../src/assistant/lab-budget.js";
import { meter } from "../../src/assistant/meter.js";
import { serializedBody } from "../support/catalog-provider.js";

const luna = "gpt-6-luna";
void it("counts outstanding reservations, settles once and refuses an overrun", async (context) => {
  const dir = mkdtempSync(join(tmpdir(), "assistant-budget-"));
  context.after(() => rmSync(dir, { force: true, recursive: true }));
  const file = join(dir, "budget.db");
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
  const original = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "offline";
  context.after(() => {
    if (original === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = original;
  });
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
  const run = (before: (bytes: number) => Promise<void>): Promise<string> =>
    generateText({
      model: createReservedAssistantModel(luna, { shareTraffic: false, beforeSend: before }),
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
