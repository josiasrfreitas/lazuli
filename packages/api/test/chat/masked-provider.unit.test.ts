import assert from "node:assert/strict";
import { it } from "node:test";
import { createChatLanguageModel } from "@lazuli/integrations/chat-model";
import { projectFacts, validateFacts } from "../../src/agent-data/index.js";
import { streamChatAnswer, type ChatRun } from "../../src/chat/run.js";
import { messageText, privateHistory } from "../../src/chat/history.js";
import { staff } from "../support/catalog-probes.js";
import { memoryChatStore } from "../support/chat-test-support.js";
import { anthropicStream, catalogStream, serializedBody } from "../support/catalog-provider.js";
import type { DirectoryEntry } from "../../src/chat/pseudonyms.js";

const teacher: DirectoryEntry = {
  kind: "PROFESSOR",
  name: "Fícticia de Prova",
  id: "fixture-professor",
};
const second = { ...teacher, name: "Docente Testável", id: "fixture-other" };
const directory = {
  people: [teacher, second],
  classes: [{ id: "fixture-class", internalCode: "ADV-FICTICIA-TUE" }],
};
const admin = staff("SYSTEM_ADMIN");
const question =
  "FICTICIA PROVA da ADV-FICTICIA-TUE? ALUNO_01_abcd 000.000.000-00 11999998888 teste@example.invalid ficha.pdf rua inventada, 9";
const forbidden =
  /F[ií]cticia|Testável|fixture-|000\.000|99998888|example\.invalid|inventada|ficha\.pdf|ADV-|ALUNO_01_abcd/iu;
const input = { groupBy: ["professor"], measures: ["parcela.previsto"] };

async function capture(
  modelId: ChatRun["modelId"],
  shareTraffic: boolean,
  custom: Partial<ChatRun> = {},
) {
  const bodies: string[] = [];
  const store = memoryChatStore({ shareTraffic });
  store.dataset = async ({ staffUser }, raw) =>
    projectFacts(
      validateFacts({ staffUser, client: "chat" }, raw)!,
      directory.people.map(({ name, id }, index) => ({
        professor: name,
        professor_id: id,
        "parcela.previsto": index + 100,
      })),
    );
  const model = createChatLanguageModel(modelId, {
    source: { OPENAI_API_KEY: "test-only", ANTHROPIC_API_KEY: "test-only" },
    fetch: (_url, init) => {
      bodies.push(serializedBody(init?.body));
      const first = bodies.length === 1;
      const answer = JSON.stringify({ show: ["1"], text: "{{1:total:parcela.previsto}}." });
      return Promise.resolve(
        modelId === "gpt-6-luna"
          ? catalogStream(first, { key: "fatos", input, answer })
          : first
            ? anthropicStream(JSON.stringify({ pedido: { key: "fatos", input } }), "tool_use")
            : anthropicStream(answer, "end_turn"),
      );
    },
  })!;
  const response = streamChatAnswer({
    model,
    modelId,
    modelFallback: false,
    access: admin,
    staffUser: admin,
    messages: [
      { role: "user", content: teacher.name },
      { role: "assistant", content: second.name },
      { role: "user", content: question },
    ],
    startedAt: new Date("2026-12-15T13:00:00Z"),
    today: "2026-12-15",
    simulateToolFailure: false,
    store,
    messageId: "test",
    sessionId: "test",
    privacy: { shareTraffic, read: async () => directory },
    ...custom,
  });
  const stream = await response.text();
  for (const body of bodies) assert.equal(forbidden.test(body), false);
  return { bodies, stream, record: store.records.at(-1)! };
}
for (const model of ["gpt-6-luna", "claude-sonnet-5-5"] as const) {
  void it(model + " protege a pergunta, histórico, ferramentas e revisão", async () => {
    const { bodies, record, stream } = await capture(model, false);
    assert.equal(bodies.length, 2);
    assert.match(bodies[0]!, /PROFESSOR_01_[a-f0-9]{6}/u);
    assert.match(bodies[1]!, /pessoas.*PROFESSOR_02_/u);
    if (model === "gpt-6-luna") assert.equal(JSON.parse(bodies[0]!).store, false);
    assert.doesNotMatch(stream, /PROFESSOR_0|vault/u);
    const rows = [
      {
        role: "ASSISTANT",
        text: messageText(record),
        session: { role: admin.role, simulatedProfile: null },
      },
    ];
    const previous = privateHistory(rows, admin);
    assert.ok(previous.vault);
    assert.doesNotMatch(JSON.stringify(previous.history), forbidden);
    assert.deepEqual(privateHistory(rows, staff("SECRETARY")), { history: [] });
    const removed = await capture(model, false, {
      privacy: {
        vault: previous.vault,
        shareTraffic: false,
        read: async () => ({ people: [], classes: [] }),
      },
      messages: [...previous.history, { role: "user", content: "E agora?" }],
    });
    assert.doesNotMatch(removed.bodies.join(""), /PROFESSOR_0/u);
    const shared = await capture(model, true);
    assert.equal(shared.bodies.length, 2);
    assert.doesNotMatch(shared.bodies.join(""), /PROFESSOR_0|\\?"pessoas\\?":\[/u);
  });
}
void it("pede a escolha local antes de qualquer envio", async () => {
  const { stream, bodies } = await capture("gpt-6-luna", false, {
    messages: [{ role: "user", content: "Ficticia?" }],
    privacy: {
      shareTraffic: false,
      read: async () => ({
        ...directory,
        people: [teacher, { ...second, name: "Ficticia Testável" }],
      }),
    },
  });
  assert.equal(bodies.length, 0);
  assert.match(stream, /Qual pessoa/u);
});
