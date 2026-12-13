import assert from "node:assert/strict";
import { it } from "node:test";
import { createChatLanguageModel, isChatModelConfigured } from "../src/chat-model.js";

void it("keeps the provider disabled without a key and constructs no model", () => {
  for (const source of [{}, { OPENAI_API_KEY: "   " }]) {
    assert.equal(isChatModelConfigured(source), false);
    assert.equal(createChatLanguageModel("gpt-6-luna", { source }), null);
  }
});
