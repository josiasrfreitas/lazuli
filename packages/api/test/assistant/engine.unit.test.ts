import assert from "node:assert/strict";
import { test } from "node:test";
import { scriptedChatModel, textStep } from "../support/chat-test-support.js";
import { createAssistant } from "../../src/assistant/engine.js";
import type { AnswerEvent } from "../../src/assistant/answer.js";
import type { Conversation } from "../../src/assistant/tools.js";
const unavailable = () => Promise.reject(new Error("unexpected read"));
const conversation: Conversation = {
  catalog: () => Promise.resolve([]),
  read: unavailable,
  keep: unavailable,
  result: unavailable,
  window: unavailable,
  mask: async (text) => text,
  deliver: async (text) => ({ text, unknown: [] }),
};
test("answers with checked text through an injected provider", async () => {
  const parts = [{ type: "text", text: "Olá!" }];
  const answer = createAssistant(
    scriptedChatModel([textStep(JSON.stringify({ parts }), { input: 10, output: 10 })]),
  );
  const events: AnswerEvent[] = [];
  const result = await answer(
    { role: "ADMIN", now: new Date(), semester: "2026.2" },
    { question: "Oi", conversation, history: { messages: [], archive: [] } },
    async (event) => {
      events.push(event);
    },
    new AbortController().signal,
  );
  assert.deepEqual(result, parts);
  assert.deepEqual(events, [{ type: "text", position: 0, delta: "Olá!" }, { type: "done" }]);
});
