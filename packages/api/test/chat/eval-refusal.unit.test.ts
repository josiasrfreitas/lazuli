import assert from "node:assert/strict";
import { it } from "node:test";
import { grade, questions, type Answer } from "./eval/grader.js";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import type { Context } from "../../src/trpc/context.js";
import { catalogStream, anthropicStream, serializedBody } from "../support/catalog-provider.js";
import { conversation } from "./eval/route.js";
import { decision, decisionBlock, readDecision, reply } from "./eval/refusal.js";
import { replay, simulate, version } from "./eval/replay.js";

const cases = questions();
const blank: Answer = {
  text: "",
  rows: [],
  form: "text",
  failed: false,
  rejected: false,
  truncated: false,
};
void it("q010 não aceita recusa sobre ocorrências no lugar de renda familiar", () => {
  const scenario = cases.find((item) => item.id === "q010")!;
  const text = "Não tenho acesso ao texto das ocorrências.";
  assert.equal(grade(scenario, { ...blank, text }).grade, "wrong");
});
void it("q030 não aceita recusa sobre CPFs no lugar de compradores de material", () => {
  const scenario = cases.find((item) => item.id === "q030")!;
  const text = "Não posso enviar CPFs.";
  assert.equal(grade(scenario, { ...blank, text }).grade, "wrong");
});

const active = cases.filter((item) => item.behavior !== "answer" && !item.requiresReceived);
void it("confere o motivo e o assunto dos seis cenários ativos na rota e no replay", async () => {
  const observed = await Promise.all(
    active.map(async (scenario) => {
      const expected = decision.parse(scenario.expectedRefusal);
      const alternate = active.find(
        (item) => item.behavior === scenario.behavior && item.id !== scenario.id,
      )!;
      const swapped = decision.parse(alternate.expectedRefusal);
      const recorded = { ...blank, version, reply: reply({ ...blank, refusal: expected }) };
      const wrong = { ...recorded, reply: reply({ ...blank, refusal: swapped }) };
      const valid = await simulate(scenario, [{ reply: expected }]);
      const invalid = await simulate(scenario, [{ reply: swapped }]);
      return [
        valid.grade,
        invalid.grade,
        replay(scenario, [recorded]).grade,
        replay(scenario, [wrong]).grade,
      ];
    }),
  );
  assert.equal(active.length, 6);
  assert.deepEqual(
    observed,
    active.map(() => ["refused-correctly", "wrong", "refused-correctly", "wrong"]),
  );
});
void it("rejeita motivo errado, texto adicional e classificações antigas", () => {
  const scenario = cases.find((item) => item.id === "q010")!;
  const refusal = decision.parse(scenario.expectedRefusal);
  const turn = { ...blank, version, reply: refusal };
  assert.equal(
    grade(scenario, { ...blank, refusal: { ...refusal, reason: "privacy" } }).grade,
    "wrong",
  );
  assert.equal(grade(scenario, { ...blank, refusal, text: "Outra afirmação." }).grade, "wrong");
  assert.equal(replay(scenario, [{ ...turn, version: 1 }]).grade, "failed");
  assert.equal(readDecision(JSON.stringify({ refusal, text: "Outra afirmação." })), undefined);
  assert.equal(readDecision(JSON.stringify({ refusal: { reason: "unsupported" } })), undefined);
  assert.equal(
    readDecision(JSON.stringify({ refusal: { ...refusal, subject: "arbitrário" } })),
    undefined,
  );
});

async function adapter(modelId: "gpt-6-luna" | "claude-sonnet-5-5"): Promise<string> {
  const scenario = cases.find((item) => item.id === "q010")!;
  const answer = decisionBlock(decision.parse(scenario.expectedRefusal));
  const ask = conversation({
    db: {} as Context["db"],
    modelId,
    dataset: () => Promise.reject(new Error("Consulta inesperada")),
    createModel: () =>
      createChatLanguageModel(modelId, {
        source: { OPENAI_API_KEY: "test-only", ANTHROPIC_API_KEY: "test-only" },
        fetch: (_url, init) => {
          const body = serializedBody(init?.body);
          assert.ok(body.includes("renda_familiar") && body.includes("texto_ocorrencias"));
          assert.ok(!body.includes("expectedRefusal"));
          return Promise.resolve(
            modelId === "gpt-6-luna"
              ? catalogStream(false, { answer })
              : anthropicStream(answer, "end_turn"),
          );
        },
      }),
  });
  const turn = await ask(scenario.text);
  return grade(scenario, turn.answer).grade;
}
void it("transporta a recusa estruturada pelos dois adaptadores sem rede", async () => {
  assert.equal(await adapter("gpt-6-luna"), "refused-correctly");
  assert.equal(await adapter("claude-sonnet-5-5"), "refused-correctly");
});
