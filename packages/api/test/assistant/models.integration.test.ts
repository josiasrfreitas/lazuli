import assert from "node:assert/strict";
import { after, before, beforeEach, it, type TestContext } from "node:test";
import { db } from "@lazuli/db";
import type { StaffUser } from "@lazuli/api";
import { answerLog, type AnswerLog } from "../../src/assistant/diagnostics.js";
import { assistantResponse } from "../../src/assistant/production.js";
import { DEFAULT_CHAT_SETTINGS } from "../../src/chat/settings.js";
import { serializedBody } from "../support/catalog-provider.js";
import {
  ADMIN,
  cleanStudentsListFixture,
  seedStudentsListFixture,
  NOW,
} from "../support/students-list-test-support.js";

const LUNA = "gpt-6-luna";
const TERRA = "gpt-6.1-terra";
const developer: StaffUser = { ...ADMIN, role: "SYSTEM_ADMIN" };
const where = { id: ADMIN.id };
const own = { staffUserId: ADMIN.id };
const settings = { id: "singleton" };

async function clean(): Promise<void> {
  await db.chatUsage.deleteMany({ where: own });
  await db.chatMessage.deleteMany({ where: { session: own } });
  await db.chatSession.deleteMany({ where: own });
}
before(async () => {
  await clean();
  await cleanStudentsListFixture();
  await seedStudentsListFixture();
  await db.user.update({ where, data: { role: "SYSTEM_ADMIN", chatVersion: "LAPIS" } });
});
beforeEach(clean);
after(async () => {
  await clean();
  await cleanStudentsListFixture();
});

/** One step of the provider: its own reasoning first, then a call or the answer. */
function step(model: string, call: boolean): Response {
  const reasoning = {
    type: "reasoning",
    id: `rs_${model}`,
    summary: [],
    encrypted_content: `sealed-${model}`,
  };
  const item = call
    ? {
        type: "function_call",
        status: "completed",
        id: `fc_${model}`,
        name: "consultar",
        call_id: `call_${model}`,
        arguments: JSON.stringify({ nome: "lista_turmas" }),
      }
    : { type: "message", id: `msg_${model}` };
  const delta = JSON.stringify({ parts: [{ type: "text", text: `Resposta ${model}.` }] });
  const events: object[] = [
    { type: "response.output_item.added", output_index: 0, item: reasoning },
    { type: "response.output_item.done", output_index: 0, item: reasoning },
    { type: "response.output_item.added", output_index: 1, item },
    ...(call
      ? []
      : [{ type: "response.output_text.delta", output_index: 1, item_id: item.id, delta }]),
    { type: "response.output_item.done", output_index: 1, item: { ...item, content: [] } },
    {
      type: "response.completed",
      response: {
        id: "resp",
        status: "completed",
        usage: { input_tokens: 100, output_tokens: 30 },
      },
    },
  ];
  return new Response(events.map((one) => `data: ${JSON.stringify(one)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });
}

type Sent = { model: string; body: string; held: number };
/** The provider, keeping each request and what the ledger had reserved when it left. */
function provider(context: TestContext, { calls = false } = {}): Sent[] {
  const sent: Sent[] = [];
  context.mock.property(process, "env", { OPENAI_API_KEY: "test-only" });
  context.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    const body = serializedBody(init?.body);
    const { model } = JSON.parse(body) as { model: string };
    const running = await db.chatUsage.findFirstOrThrow({ where: { ...own, status: "running" } });
    const first = sent.every((one) => one.model !== model);
    sent.push({ model, body, held: Number(running.uncertainUsd) });
    return step(model, calls && first);
  });
  return sent;
}

type Question = { turn: string; model?: string; effort?: string; conversation?: string };
function ask(question: Question, staffUser = developer): Promise<Response> {
  return assistantResponse(
    { db, staffUser, now: NOW },
    new Request("http://localhost/api/assistente", {
      method: "POST",
      body: JSON.stringify({ type: "answer", question: "Quantas turmas?", ...question }),
    }),
  );
}
async function answered(question: Question, staffUser = developer): Promise<string> {
  const response = await ask(question, staffUser);
  return response.text();
}

void it("refuses a model outside the list, and any model asked by who is not the developer", async (context) => {
  const sent = provider(context);
  const turn = crypto.randomUUID();
  for (const model of ["gpt-6.2-sol", "claude-opus-5-5", "", "GPT-6-LUNA"]) {
    const refused = await ask({ turn, model });
    assert.equal(refused.status, 400, model);
  }
  const unknown = await ask({ turn, effort: "xhigh" });
  assert.equal(unknown.status, 400);
  const previous = await db.chatSettings.findUnique({ where: settings });
  const values = { ...DEFAULT_CHAT_SETTINGS, allowedUserIds: [ADMIN.id] };
  await db.user.update({ where, data: { role: "ADMIN" } });
  try {
    await db.chatSettings.upsert({
      where: settings,
      create: { ...settings, ...values },
      update: values,
    });
    for (const model of [LUNA, TERRA]) {
      const refused = await ask({ turn, model }, ADMIN);
      assert.equal(refused.status, 403, model);
    }
    const thinking = await ask({ turn, effort: "low" }, ADMIN);
    assert.equal(thinking.status, 403);
    assert.equal(sent.length, 0);
    assert.equal(await db.chatUsage.count({ where: own }), 0);
    // Without the field the same person is answered by the server's model, which is not named.
    const answer = await answered({ turn }, ADMIN);
    assert.match(answer, /\{"type":"done"\}/u);
    assert.deepEqual(
      sent.map(({ model }) => model),
      [LUNA],
    );
    // Offering another model in the settings does not change who answers the staff.
    const offer = (offeredModelIds: string[]): Promise<object> =>
      db.chatSettings.update({
        where: settings,
        data: { offeredModelIds, defaultModelId: offeredModelIds[0]! },
      });
    await offer([LUNA, TERRA]);
    await answered({ turn: crypto.randomUUID() }, ADMIN);
    assert.equal(sent.at(-1)?.model, LUNA);
    await offer(["gpt-6.2-sol"]);
    const count = sent.length;
    const withdrawn = await answered({ turn: crypto.randomUUID() }, ADMIN);
    assert.match(withdrawn, /"reason":"budget"/u);
    assert.equal(sent.length, count);
  } finally {
    await db.user.update({ where, data: { role: "SYSTEM_ADMIN" } });
    await db.chatSettings.deleteMany({ where: settings });
    if (previous) await db.chatSettings.create({ data: previous });
  }
});

const lunaPrice = { model: LUNA, input: 0.1, cached: 0.01, output: 0.5 };
const terraPrice = { model: TERRA, input: 1, cached: 0.05, output: 5 };
for (const { asked, effort, used, model, input, cached, output } of [
  { ...lunaPrice, asked: undefined, effort: undefined, used: "medium" },
  { ...lunaPrice, asked: undefined, effort: "high", used: "high" },
  { ...lunaPrice, asked: LUNA, effort: "low", used: "low" },
  { ...terraPrice, asked: TERRA, effort: undefined, used: "low" },
  { ...terraPrice, asked: TERRA, effort: "medium", used: "medium" },
])
  void it(`reserves, charges and records ${model} at its own price with ${used} effort when asked for ${asked ?? "no model"} and ${effort ?? "no effort"}`, async (context) => {
    const sent = provider(context);
    const logged: string[][] = [];
    context.mock.method(answerLog, "write", (line: AnswerLog) =>
      logged.push([line.model, line.effort]),
    );
    const turn = crypto.randomUUID();
    const answer = await answered({
      turn,
      ...(asked ? { model: asked } : {}),
      ...(effort ? { effort } : {}),
    });
    assert.match(answer, new RegExp(`"type":"done","model":"${model}","effort":"${used}"`, "u"));
    const [request] = sent;
    assert.ok(request);
    assert.equal(request.model, model);
    const { reasoning } = JSON.parse(request.body) as { reasoning: { effort: string } };
    assert.equal(reasoning.effort, used);
    // One token per byte and 2,000 of framing, with 4,500 of answer.
    const ceiling = ((Buffer.byteLength(request.body) + 2000) * input + 4500 * output) / 1_000_000;
    assert.ok(Math.abs(request.held - ceiling) < 1e-6, `${request.held} is not ${ceiling}`);
    const usage = await db.chatUsage.findUniqueOrThrow({ where: { messageId: turn } });
    assert.deepEqual(
      {
        model: usage.modelId,
        prices: [
          usage.inputUsdPerMillion,
          usage.cachedInputUsdPerMillion,
          usage.outputUsdPerMillion,
        ].map(Number),
        tokens: [usage.inputTokens, usage.outputTokens],
        held: usage.uncertainUsd,
        shared: usage.sharedTraffic,
      },
      {
        model,
        prices: [input, cached, output],
        tokens: [100, 30],
        held: null,
        shared: false,
      },
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(logged, [[model, used]]);
  });

void it("keeps the conversation and leaves the other model's own items behind when the model changes", async (context) => {
  const sent = provider(context, { calls: true });
  const conversation = crypto.randomUUID();
  await answered({ turn: conversation, model: LUNA });
  const second = crypto.randomUUID();
  await answered({ turn: second, conversation, model: TERRA });
  await answered({ turn: crypto.randomUUID(), conversation, model: LUNA });
  assert.deepEqual(
    sent.map(({ model }) => model),
    [LUNA, LUNA, TERRA, TERRA, LUNA],
  );
  const [lunaStart = "", lunaEnd = "", terraStart = "", terraEnd = "", lunaBack = ""] = sent.map(
    ({ body }) => body,
  );
  // Each model reads its own reasoning inside its turn.
  assert.doesNotMatch(lunaStart, /sealed-/u);
  assert.match(lunaEnd, /sealed-gpt-6-luna/u);
  assert.match(terraEnd, /sealed-gpt-6\.1-terra/u);
  for (const body of [terraStart, terraEnd]) {
    assert.doesNotMatch(body, /sealed-gpt-6-luna|(?:rs|fc|msg)_gpt-6-luna/u);
    // The call, its result and the answer are still there.
    assert.match(body, /"call_id":"call_gpt-6-luna"/u);
    assert.match(body, /"type":"function_call_output"/u);
    assert.match(body, /Resposta gpt-6-luna/u);
  }
  assert.doesNotMatch(lunaBack, /sealed-|(?:rs|fc|msg)_gpt/u);
  assert.match(lunaBack, /Resposta gpt-6\.1-terra/u);
  const rows = await db.chatUsage.findMany({
    where: own,
    orderBy: { message: { position: "asc" } },
  });
  assert.deepEqual(
    rows.map(({ modelId }) => modelId),
    [LUNA, TERRA, LUNA],
  );
  // Asked again with another choice, an answer already given comes back with who gave it.
  const replayed = await answered({ turn: second, conversation, model: LUNA });
  assert.match(replayed, /"type":"done","model":"gpt-6\.1-terra"/u);
  assert.equal(sent.length, 5);
});

void it("reads a conversation saved without its model as Luna's", async (context) => {
  const sent = provider(context, { calls: true });
  const conversation = crypto.randomUUID();
  await answered({ turn: conversation, model: LUNA });
  const saved = await db.assistantTurn.findFirstOrThrow({ where: { sessionId: conversation } });
  const { model, ...payload } = saved.payload as { model?: string };
  assert.equal(model, LUNA);
  await db.assistantTurn.updateMany({ where: { sessionId: conversation }, data: { payload } });
  await answered({ turn: crypto.randomUUID(), conversation, model: TERRA });
  const next = sent.at(-2);
  assert.equal(next?.model, TERRA);
  assert.doesNotMatch(next.body, /sealed-gpt-6-luna/u);
});
