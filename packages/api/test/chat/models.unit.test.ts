import assert from "node:assert/strict";
import { it } from "node:test";

import { CHAT_MODEL_IDS, chatModelOptions, estimateChatCostUsd } from "../../src/chat/models.js";

void it("prices cached input at the cached rate and reasoning as part of output", () => {
  // gpt-6-luna: (600 uncached x $0.10 + 400 cached x $0.01 + 200 output x $0.50) / 1M tokens.
  assert.equal(
    estimateChatCostUsd("gpt-6-luna", {
      inputTokens: 1000,
      cachedInputTokens: 400,
      cacheWriteTokens: null,
      outputTokens: 200,
    }),
    0.000164,
  );
  // gpt-6.2-sol without a cached-token report: (1000 x $2 + 200 x $10) / 1M tokens.
  assert.equal(
    estimateChatCostUsd("gpt-6.2-sol", {
      inputTokens: 1000,
      cachedInputTokens: null,
      cacheWriteTokens: null,
      outputTokens: 200,
    }),
    0.004,
  );
});

void it("prices cache writes once at 125% of the input rate, separately from reads", () => {
  // Sol: 500 normal inputs at $2, 400 reads at $0.10 and 100 writes at $2.50 per million.
  assert.equal(
    estimateChatCostUsd("gpt-6.2-sol", {
      inputTokens: 1000,
      cachedInputTokens: 400,
      cacheWriteTokens: 100,
      outputTokens: 0,
    }),
    0.00129,
  );
});
void it("gives no estimate for a model that is not in the price table", () => {
  assert.equal(
    estimateChatCostUsd("gpt-0-retired", {
      inputTokens: 1,
      cachedInputTokens: 0,
      cacheWriteTokens: null,
      outputTokens: 1,
    }),
    null,
  );
});

void it("offers exactly the accepted models, each with its list price per million tokens", () => {
  const options = chatModelOptions();
  assert.deepEqual(
    options.map((option) => option.id),
    [...CHAT_MODEL_IDS],
  );
  assert.deepEqual(options[0], {
    id: "gpt-6-luna",
    inputUsdPerMillion: 0.1,
    outputUsdPerMillion: 0.5,
  });
});

void it("rejects negative counter credits at the cost boundary", () => {
  assert.throws(
    () =>
      estimateChatCostUsd("gpt-6-luna", {
        inputTokens: 100,
        outputTokens: -100000,
        cachedInputTokens: null,
        cacheWriteTokens: null,
      }),
    RangeError,
  );
});
