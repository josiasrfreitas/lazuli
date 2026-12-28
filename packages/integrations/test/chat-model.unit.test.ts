import assert from "node:assert/strict";
import { it } from "node:test";
import {
  AssistantLimitError,
  createChatLanguageModel,
  createOfflineAssistantModel,
  isChatModelConfigured,
} from "../src/chat-model.js";

void it("keeps the provider disabled without a key and constructs no model", () => {
  for (const source of [{}, { OPENAI_API_KEY: "   " }]) {
    assert.equal(isChatModelConfigured(source), false);
    assert.equal(createChatLanguageModel("gpt-6-luna", { source }), null);
  }
});

void it("refuses an oversized provider step before the HTTP call", async () => {
  let called = false;
  const model = createChatLanguageModel("gpt-6-luna", {
    source: { OPENAI_API_KEY: "test-only" },
    fetch: () => {
      called = true;
      return Promise.reject(new Error("unexpected provider call"));
    },
  });
  assert.ok(model);
  await assert.rejects(
    Promise.resolve(
      model.doStream({
        prompt: [{ role: "user", content: [{ type: "text", text: "á".repeat(10_000) }] }],
      }),
    ),
    /input budget/u,
  );
  assert.equal(called, false);
});

void it("selects only the configured project and never falls back from shared traffic", async () => {
  const source = { OPENAI_API_KEY: "private-test", OPENAI_SHARED_TRAFFIC_API_KEY: "shared-test" };
  assert.equal(
    createChatLanguageModel("gpt-6-luna", {
      source: { OPENAI_API_KEY: "private-test" },
      shareTraffic: true,
    }),
    null,
  );
  for (const shareTraffic of [false, true]) {
    let matched = false;
    const model = createChatLanguageModel("gpt-6-luna", {
      source,
      shareTraffic,
      fetch: (_url, init) => {
        matched =
          new Headers(init?.headers).get("authorization") ===
          (shareTraffic ? "Bearer shared-test" : "Bearer private-test");
        return Promise.reject(new Error("captured"));
      },
    });
    assert.ok(model);
    await assert.rejects(
      Promise.resolve(
        model.doStream({ prompt: [{ role: "user", content: [{ type: "text", text: "Olá" }] }] }),
      ),
      /captured/u,
    );
    assert.ok(matched);
  }
});

void it("does not count sealed reasoning against the assistant's question size", async () => {
  let sent = 0;
  const model = createOfflineAssistantModel("gpt-6-luna", {
    shareTraffic: false,
    fetch: () => {
      sent++;
      return Promise.reject(new Error("captured"));
    },
  });
  const ask = (text: string, sealed: string): Promise<object> =>
    Promise.resolve(
      model.doStream({
        prompt: [
          {
            role: "assistant",
            content: [
              {
                type: "reasoning",
                text: "",
                providerOptions: { openai: { itemId: "rs_1", reasoningEncryptedContent: sealed } },
              },
            ],
          },
          { role: "user", content: [{ type: "text", text }] },
        ],
        providerOptions: { openai: { store: false } },
      }),
    );
  await assert.rejects(ask("Olá", "x".repeat(200_000)), /captured/u);
  assert.equal(sent, 1);
  await assert.rejects(ask("x".repeat(140_000), "x"), AssistantLimitError);
  await assert.rejects(
    ask('"encrypted_content":"' + "x".repeat(140_000) + '"', "x"),
    AssistantLimitError,
  );
  await assert.rejects(ask("Olá", "x".repeat(1_100_000)), AssistantLimitError);
  assert.equal(sent, 1);
});
