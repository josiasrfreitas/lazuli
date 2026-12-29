import assert from "node:assert/strict";
import { it } from "node:test";
import { createOfflineAssistantModel } from "@lazuli/integrations/chat-model";
import type { ModelMessage } from "ai";
import type { AnswerEvent } from "../../src/assistant/answer.js";
import { createAssistant } from "../../src/assistant/engine.js";
import { conversationLimit, fitted } from "../../src/assistant/request-size.js";
import type { Conversation } from "../../src/assistant/session.js";
import { catalogStream, serializedBody } from "../support/catalog-provider.js";

function read(id: string, size: number): ModelMessage[] {
  const value = {
    id,
    nome: "lista_parcelas",
    colunas: ["aluno"],
    total: 1,
    filtros: {},
    corte: false,
    linhas: [{ aluno: id + "x".repeat(size) }],
  };
  return [
    {
      role: "assistant",
      content: [{ type: "tool-call", toolCallId: id, toolName: "consultar", input: {} }],
    },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: id,
          toolName: "consultar",
          output: { type: "json", value },
        },
      ],
    },
  ];
}
const large = 30_000;
const dashboard = (): ModelMessage[] => [
  { role: "user", content: "Monta um painel" },
  ...["r1", "r2", "r3", "r4", "r5"].flatMap((id) => read(id, large)),
  { role: "assistant", content: "Painel" },
];
function unexpected(): Promise<never> {
  return Promise.reject(new Error("unexpected read"));
}
const conversation: Conversation = {
  catalog: () => Promise.resolve([]),
  discard: () => Promise.resolve(),
  read: unexpected,
  keep: unexpected,
  result: unexpected,
  window: unexpected,
  mask: (text) => Promise.resolve(text),
  deliver: (text) => Promise.resolve({ text, unknown: [] }),
};
function ask(send: typeof fetch, messages: ModelMessage[]): Promise<AnswerEvent[]> {
  const events: AnswerEvent[] = [];
  const model = createOfflineAssistantModel("gpt-6-luna", { shareTraffic: false, fetch: send });
  return createAssistant(model)(
    { role: "ADMIN", now: new Date(), semester: "2026.2" },
    { conversation, question: "Agora só do segundo semestre", history: { messages, archive: [] } },
    (event) => {
      events.push(event);
      return Promise.resolve();
    },
    new AbortController().signal,
  ).then(() => events);
}
const answer = JSON.stringify({ parts: [{ type: "text", text: "Pronto." }] });

void it("answers after a dashboard whose reads would not fit in one request", async () => {
  const bodies: string[] = [];
  const events = await ask((_url, init) => {
    bodies.push(serializedBody(init?.body));
    return Promise.resolve(catalogStream(false, { answer }));
  }, dashboard());
  assert.deepEqual(events.at(-1), { type: "done" });
  assert.equal(bodies.length, 1);
  assert.match(bodies[0]!, /Linhas omitidas para caber/u);
});
void it("reduces the oldest results first and keeps the ones not yet seen", () => {
  const messages = [...dashboard(), { role: "user" as const, content: "E agora?" }];
  const latest = read("r6", large);
  const result = JSON.stringify(fitted([...messages, ...latest]));
  const whole = ["r1", "r2", "r3", "r4", "r5", "r6"].filter((id) => result.includes(id + "xxx"));
  assert.deepEqual(whole, ["r5", "r6"]);
  assert.ok(result.includes('"id":"r1"'));
  assert.ok(Buffer.byteLength(result) <= conversationLimit);
});
void it("reduces even the ones not yet seen when many reads at once fill the request", () => {
  const reads = ["r1", "r2", "r3", "r4", "r5"].map((id) => read(id, large));
  const messages: ModelMessage[] = [
    { role: "user", content: "Lista quem deve, com a frequência de cada um" },
    { role: "assistant", content: reads.flatMap(([call]) => call!.content as []) },
    { role: "tool", content: reads.flatMap(([, result]) => result!.content as []) },
  ];
  const result = JSON.stringify(fitted(messages));
  assert.ok(Buffer.byteLength(result) <= conversationLimit);
  assert.ok(result.includes("r5xxx"));
  assert.ok(!result.includes("r1xxx"));
});
void it("leaves a conversation that fits as it is", () => {
  const messages = read("r1", 100);
  assert.equal(fitted(messages), messages);
});
void it("does not count sealed reasoning, which has a limit of its own", () => {
  const messages: ModelMessage[] = [
    {
      role: "assistant",
      content: [
        {
          type: "reasoning",
          text: "",
          providerOptions: {
            openai: { reasoningEncryptedContent: "x".repeat(conversationLimit * 2) },
          },
        },
      ],
    },
    ...read("r1", large),
    { role: "assistant", content: "Fim" },
  ];
  assert.equal(fitted(messages), messages);
});
void it("tells the model, with the last step, how to say what did not fit", async () => {
  const bodies: string[] = [];
  const calls = 9;
  await ask((_url, init) => {
    bodies.push(serializedBody(init?.body));
    return Promise.resolve(catalogStream(bodies.length <= calls, { answer }));
  }, []);
  const told = bodies.map((body) => body.includes("não coube nesta resposta"));
  assert.deepEqual(told, [...Array.from({ length: calls }, () => false), true]);
});
