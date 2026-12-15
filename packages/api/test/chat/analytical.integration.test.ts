import assert from "node:assert/strict";
import { after, it } from "node:test";
import { db } from "@lazuli/db";
import { runDataset } from "@lazuli/api";
import { staff } from "../support/catalog-probes.js";
import { analytical } from "../support/facts/analytical.js";
import { snapshotQuestions } from "../support/facts/questions.js";
import {
  memoryChatStore,
  memoryResponder,
  scriptedChatModel,
  chatRequest,
  datasetStep,
} from "../support/chat-test-support.js";
void after(() => db.$disconnect());
void it("executes forty analytical questions through the single chat read", async () => {
  assert.equal(analytical.length, 30);
  const now = new Date("2020-03-15T12:00:00Z");
  assert.equal(snapshotQuestions.length, 10);
  const operational = snapshotQuestions.map((example) => ({
    ...example,
    origin: example.question,
  }));
  for (const { question, input, origin } of [...analytical, ...operational]) {
    const store = memoryChatStore();
    const model = scriptedChatModel([datasetStep(input, { input: 10, output: 5 })]);
    const reads: import("@lazuli/api").JsonValue[] = [];
    store.dataset = async ({ staffUser }, raw) => {
      reads.push(raw);
      return runDataset({ db, client: "chat", staffUser, now }, raw);
    };
    const response = await memoryResponder({ createModel: () => model }, store)(
      { db, staffUser: staff("SYSTEM_ADMIN"), now },
      chatRequest({ question }),
    );
    const body = await response.text();
    // The model proposes enrollment for these current student counts.
    const expected = ["BI1", "BI18", "OP4"].includes(origin)
      ? { ...input, measures: ["aluno.total"] }
      : input;
    assert.deepEqual(reads, [{ dataset: "recebiveis", ...expected }], origin);
    assert.equal(store.records.at(-1)?.toolCalls[0]?.outcome, "ok", origin);
    assert.match(body, /"analysis"/u, origin);
    assert.equal(model.doStreamCalls.length, 1);
  }
});
