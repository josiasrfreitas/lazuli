import { readStudentAges } from "../../src/dashboard/home-audience.js";
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { db, createDbClient } from "@lazuli/db";
import { catalogStream } from "../support/catalog-provider.js";
import { begin, enabled, finish, reserve } from "../../src/assistant/ledger.js";
import { restore, serialize } from "../../src/assistant/persistence.js";
import {
  exportConversation,
  forgetConversation,
  openConversation,
} from "../../src/assistant/session.js";
import { previousChoices } from "../../src/assistant/history.js";
import { assistantResponse } from "../../src/assistant/production.js";
import { answerLog } from "../../src/assistant/diagnostics.js";
import { nameLists } from "../../src/assistant/names/load.js";
import { lists } from "../support/name-lists.js";
import {
  ADMIN,
  fullNameOf,
  cleanStudentsListFixture,
  seedStudentsListFixture,
  NOW,
} from "../support/students-list-test-support.js";

const session = { db, staffUser: { ...ADMIN, role: "SYSTEM_ADMIN" as const }, now: NOW };
const where = { id: ADMIN.id };
const hour = 3_600_000;
const read = nameLists.read.bind(nameLists);
const sessionId = crypto.randomUUID();
async function clean(): Promise<void> {
  await db.chatUsage.deleteMany({ where: { staffUserId: ADMIN.id } });
  await db.chatMessage.deleteMany({ where: { session: { staffUserId: ADMIN.id } } });
  await db.chatSession.deleteMany({ where: { staffUserId: ADMIN.id } });
  await cleanStudentsListFixture();
}
before(async () => {
  nameLists.read = () => Promise.resolve(lists);
  await clean();
  await seedStudentsListFixture();
  await db.user.update({ where, data: { role: "SYSTEM_ADMIN" } });
});
after(clean);
void it("requires both the existing chat grant and a separate personal opt-in", async () => {
  const denied = await assistantResponse(session, new Request("http://localhost/api/assistente"));
  assert.equal(denied.status, 403);
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  assert.equal(await enabled(db, ADMIN), false);
  await db.user.update({ where, data: { chatVersion: "CURRENT" } });
});
async function saveClassList(previous?: string): Promise<string> {
  const lease = await begin(session, { sessionId: previous ?? sessionId, fresh: !previous });
  const active = await restore(session, previous);
  const conversation = await openConversation(session, active.local, {
    signal: new AbortController().signal,
  });
  const alias = await conversation.mask(fullNameOf("Ana Attend"));
  assert.match(alias, /^ALUNO_\d+$/u);
  const { id } = await conversation.read({ nome: "lista_turmas" });
  active.history.archive.push({
    question: "Turmas?",
    answer: "Turmas",
    ids: [id],
    calls: new Map([[id, { nome: "lista_turmas" }]]),
    table: id,
  });
  const value = await serialize(session, active);
  assert.ok(!value.includes(fullNameOf("Ana Attend")));
  await forgetConversation(session, active.local);
  await finish(session, { lease, checkpoint: { ordinal: active.ordinal, value }, aborted: false });
  return alias;
}
void it("restores results across replicas, serializes turns and renews expiry only on completion", async () => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  const alias = await saveClassList();
  const later = { ...session, now: new Date(NOW.getTime() + hour) };
  const lease = await begin(later, { sessionId, fresh: false });
  await assert.rejects(begin(later, { sessionId, fresh: false }), /running/);
  const active = await restore(later, sessionId);
  const conversation = await openConversation(later, active.local, {
    signal: new AbortController().signal,
  });
  const snapshot = await exportConversation(later, active.local);
  assert.deepEqual(snapshot.mentions, [alias]);
  assert.deepEqual(snapshot.readIds, ["r1"]);
  assert.deepEqual(await conversation.deliver(alias), {
    text: fullNameOf("Ana Attend"),
    unknown: [],
  });
  const result = await conversation.result("r1");
  assert.equal(result.name, "lista_turmas");
  assert.equal(active.history.archive[0]?.calls.get("r1")?.nome, "lista_turmas");
  const value = await serialize(later, active);
  await forgetConversation(later, active.local);
  await finish(later, { lease, checkpoint: { ordinal: active.ordinal, value }, aborted: false });
  const saved = await db.assistantTurn.findMany({ where: { sessionId } });
  assert.equal(saved.length, 1);
  assert.equal(saved[0]?.expiresAt.getTime(), NOW.getTime() + 3 * hour);
  await assert.rejects(
    restore({ ...session, now: new Date(NOW.getTime() + 3 * hour) }, sessionId),
    /expired/,
  );
});
void it("denies over-budget requests and keeps the ceiling on an interrupted request", async () => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  const lease = await begin(session, { sessionId: crypto.randomUUID(), fresh: true });
  const hold = reserve(session, lease);
  await assert.rejects(hold(1_000_000), /budget/);
  const settle = await hold(0.01);
  const duplicate = settle;
  await settle(0.001, {
    inputTokens: 10,
    cachedInputTokens: 2,
    outputTokens: 5,
    reasoningTokens: 1,
  });
  await hold(0.02);
  await duplicate(0.001, {
    inputTokens: 10,
    cachedInputTokens: 2,
    outputTokens: 5,
    reasoningTokens: 1,
  });
  await finish(session, { lease, aborted: true });
  const row = await db.chatUsage.findUniqueOrThrow({
    where: { messageId: lease.messageId },
    include: { message: true },
  });
  assert.equal(row.message.text, "");
  assert.equal(row.modelRequests, 2);
  assert.equal(row.inputTokens, 10);
  assert.equal(row.sharedTraffic, false);
  assert.equal(Number(row.uncertainUsd), 0.02);
});

async function ask(turn: string, client = db): Promise<string> {
  const request = new Request("http://localhost/api/assistente", {
    method: "POST",
    body: JSON.stringify({ type: "answer", turn, question: "Quantas turmas?" }),
  });
  const response = await assistantResponse({ ...session, db: client }, request);
  return response.text();
}
void it("replays a completed turn and refuses its concurrent duplicate before reserving again", async (context) => {
  const replica = createDbClient();
  context.after(() => replica.$disconnect());
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  context.mock.property(process, "env", { OPENAI_API_KEY: "test-only" });
  const turn = crypto.randomUUID();
  const answer = JSON.stringify({
    parts: [
      { type: "text", text: "Concluído (matriculado_agora=true)." },
      { type: "table", result: "r1", columns: ["turma"], title: "Turmas" },
    ],
  });
  const send = context.mock.method(globalThis, "fetch", async () => {
    const concurrent = await ask(turn, replica);
    assert.match(concurrent, /"reason":"running"/);
    return catalogStream(false, { answer });
  });
  const first = await ask(turn);
  assert.match(first, /"type":"done"/);
  assert.match(first, /"type":"omitted","position":1/);
  await saveClassList(turn);
  // The details belong to the live answer only: nothing stores them to send again.
  assert.equal(await ask(turn, replica), first.replace(/^\{"type":"details".*\n/mu, ""));
  assert.doesNotMatch(first, /matriculado_agora/u);
  assert.equal(send.mock.callCount(), 2);
  assert.equal(await db.chatUsage.count({ where: { sessionId: turn } }), 2);
});
void it("does not repeat paid sends for a 429, a dropped request or a duplicate of a failed turn", async (context) => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  context.mock.property(process, "env", { OPENAI_API_KEY: "test-only" });
  const turn = crypto.randomUUID();
  const send = context.mock.method(globalThis, "fetch", () =>
    Promise.reject(new TypeError("fetch failed")),
  );
  send.mock.mockImplementationOnce(() =>
    Promise.resolve(new Response("busy", { status: 429, headers: { "retry-after": "7" } })),
  );
  assert.match(await ask(turn), /"reason":"busy","retryAfterSeconds":7/);
  assert.match(await ask(turn), /"reason":"gone"/);
  assert.match(await ask(crypto.randomUUID()), /"reason":"connection"/);
  assert.equal(send.mock.callCount(), 2);
  assert.equal(await db.assistantTurn.count({ where: { sessionId: turn } }), 0);
});

void it("keeps a second reservation in the period of its ledger row or refuses it", async () => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  const clock = { ...session, now: new Date("2044-05-01T02:59:59.000Z") };
  const lease = await begin(clock, { sessionId: crypto.randomUUID(), fresh: true });
  const hold = reserve(clock, lease);
  const settle = await hold(0.01);
  await settle(0.001, {
    inputTokens: 10,
    cachedInputTokens: 0,
    outputTokens: 5,
    reasoningTokens: 0,
  });
  clock.now = new Date("2044-05-01T03:00:00.000Z");
  await assert.rejects(hold(0.01), /period/i);
  await finish(clock, { lease, aborted: false });
  const usage = await db.chatUsage.findUniqueOrThrow({ where: { messageId: lease.messageId } });
  assert.equal(usage.modelRequests, 1);
  assert.equal(usage.inputTokens, 10);
  assert.equal(usage.uncertainUsd, null);
});

void it("restores a masked mention from the database without storing its literal", async () => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  const id = crypto.randomUUID();
  const lease = await begin(session, { sessionId: id, fresh: true });
  const active = await restore(session);
  const options = { signal: new AbortController().signal };
  const conversation = await openConversation(session, active.local, options);
  const literal = "Inexistentissima";
  const question = await conversation.mask("aluna " + literal);
  const marker = question.match(/PESSOA_NAO_LOCALIZADA_\d+/u)?.[0];
  assert.ok(marker);
  active.history.archive.push({
    question,
    answer: marker,
    ids: [],
    calls: new Map(),
    table: undefined,
  });
  const value = await serialize(session, active);
  assert.ok(!value.includes(literal));
  await forgetConversation(session, active.local);
  await finish(session, { lease, checkpoint: { ordinal: active.ordinal, value }, aborted: false });
  const restored = await restore(session, id);
  const next = await openConversation(session, restored.local, options);
  assert.deepEqual(await next.deliver(marker), { text: "esse nome", unknown: [] });
  await forgetConversation(session, restored.local);
});

void it("restores all masked options even when the reply only mentioned payers", async () => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  const id = crypto.randomUUID();
  const lease = await begin(session, { sessionId: id, fresh: true });
  const active = await restore(session);
  const options = { signal: new AbortController().signal };
  const conversation = await openConversation(session, active.local, options);
  await db.student.updateMany({
    where: { fullName: fullNameOf("Zoe Birthday") },
    data: { fullName: fullNameOf("Joana Other") },
  });
  const chosen = await conversation.mask(fullNameOf("Joana Extra"));
  for (const suffix of ["Elisa Overdue", "Felipe Settled"]) {
    await db.payer.updateMany({
      where: { name: fullNameOf("Payer " + suffix) },
      data: { name: fullNameOf("Payer " + suffix + " Extra") },
    });
  }
  const question = await conversation.mask("Extra");
  const tokens = question.match(/ALUNO_\d+/gu) ?? [];
  assert.equal(tokens.length, 3);
  const payers = question.match(/PAGADOR_\d+/gu) ?? [];
  assert.equal(payers.length, 2);
  const text = payers.join(" ou ") + "?";
  const answer = JSON.stringify({ parts: [{ type: "text", text }] });
  active.history.archive.push({ question, answer, table: undefined, ids: [], calls: new Map() });
  const value = await serialize(session, active);
  await forgetConversation(session, active.local);
  await finish(session, { lease, checkpoint: { ordinal: active.ordinal, value }, aborted: false });
  const restored = await restore(session, id);
  const choices = previousChoices(restored.history);
  assert.deepEqual(choices, new Set([...tokens, ...payers]));
  const next = await openConversation(session, restored.local, options);
  assert.match(await next.mask("A Joana."), /PESSOA_AMBIGUA_/u);
  assert.equal(await next.mask("A Joana.", choices), "A " + chosen + ".");
  restored.history.archive.push({
    question: "Oi",
    answer,
    table: undefined,
    ids: [],
    calls: new Map(),
  });
  assert.equal(previousChoices(restored.history).size, 0);
  await forgetConversation(session, restored.local);
});

void it("replays a stored legacy chart and preserves an explicit form on the same result", async (context) => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  const turn = crypto.randomUUID();
  const lease = await begin(session, { sessionId: turn, fresh: true, turn });
  const active = await restore(session);
  const conversation = await openConversation(session, active.local, {
    signal: new AbortController().signal,
  });
  const { id } = await conversation.read({ nome: "lista_turmas" });
  const old = { type: "chart", result: id, title: "Turmas", ["x"]: "turma", ["y"]: "vagas" };
  const parts = [old, { ...old, form: "bar-horizontal", extra: [], split: null }];
  active.history.archive.push({
    turn,
    question: "Quantas turmas?",
    answer: JSON.stringify({ parts }),
    ids: [id],
    calls: new Map([[id, { nome: "lista_turmas" }]]),
    table: undefined,
  });
  const value = await serialize(session, active);
  await forgetConversation(session, active.local);
  await finish(session, { lease, checkpoint: { ordinal: active.ordinal, value }, aborted: false });
  const send = context.mock.method(globalThis, "fetch", () =>
    Promise.reject(new Error("Unexpected provider call")),
  );
  const replayed = await ask(turn);
  assert.doesNotMatch(replayed, /"type":"(?:failed|text)"/u);
  assert.match(replayed, /"type":"done"/u);
  assert.match(replayed, /"form":"bar"/u);
  assert.match(replayed, /"form":"bar-horizontal"/u);
  assert.equal(send.mock.callCount(), 0);
});

void it("groups the same active student records as Analytics on the fixture date", async () => {
  const active = await restore(session);
  try {
    const chat = await openConversation(session, active.local, {
      signal: new AbortController().signal,
    });
    const { result } = await chat.read({ nome: "lista_alunos", filtros: { situacao: "ACTIVE" } });
    const { total, groups } = await readStudentAges(db, NOW);
    assert.ok(total > 0);
    assert.equal(result.rows.length, total);
    for (const group of groups)
      assert.equal(
        result.rows.filter((row) => row.faixa_etaria === group.label).length,
        group.count,
        group.label,
      );
  } finally {
    await forgetConversation(session, active.local);
  }
});

void it("answers the same when the log of the answer fails", async (context) => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  context.mock.property(process, "env", { OPENAI_API_KEY: "test-only" });
  const answer = JSON.stringify({ parts: [{ type: "text", text: "Pronto." }] });
  context.mock.method(globalThis, "fetch", () => Promise.resolve(catalogStream(false, { answer })));
  const written: object[] = [];
  const write = context.mock.method(answerLog, "write", (details: object) => {
    written.push(details);
  });
  const normal = await ask(crypto.randomUUID());
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(written.length, 1);
  assert.doesNotMatch(JSON.stringify(written), /Quantas turmas|Pronto/u);
  write.mock.mockImplementation(() => {
    throw new Error("log");
  });
  assert.equal(await ask(crypto.randomUUID()), normal);
  assert.match(normal, /"type":"done"/u);
  assert.doesNotMatch(normal, /"type":"failed"/u);
});

void it("sends the details of the answer only to the developer's account, before it ends", async (context) => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  context.mock.property(process, "env", { OPENAI_API_KEY: "test-only" });
  const answer = JSON.stringify({ parts: [{ type: "text", text: "Pronto." }] });
  context.mock.method(globalThis, "fetch", () => Promise.resolve(catalogStream(false, { answer })));
  const answered = await ask(crypto.randomUUID());
  const events = answered
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { type: string; details?: { tools: object[] } });
  assert.deepEqual(
    events.slice(-2).map(({ type }) => type),
    ["details", "done"],
  );
  assert.ok(Array.isArray(events.at(-2)?.details?.tools));
  const admin = { ...session, staffUser: ADMIN };
  const settings = { where: { id: "singleton" } };
  const granted = await db.chatSettings.findUnique({
    ...settings,
    select: { allowedUserIds: true },
  });
  await db.chatSettings.upsert({
    ...settings,
    create: { id: "singleton", allowedUserIds: [ADMIN.id] },
    update: { allowedUserIds: [...(granted?.allowedUserIds ?? []), ADMIN.id] },
  });
  await db.user.update({ where, data: { role: "ADMIN" } });
  context.after(async () => {
    await db.user.update({ where, data: { role: "SYSTEM_ADMIN" } });
    await (granted
      ? db.chatSettings.update({ ...settings, data: { allowedUserIds: granted.allowedUserIds } })
      : db.chatSettings.delete(settings));
  });
  const request = new Request("http://localhost/api/assistente", {
    method: "POST",
    body: JSON.stringify({
      type: "answer",
      turn: crypto.randomUUID(),
      question: "Quantas turmas?",
    }),
  });
  const response = await assistantResponse(admin, request);
  const plain = await response.text();
  assert.match(plain, /"type":"done"/u);
  assert.doesNotMatch(plain, /"type":"details"/u);
});

async function say(fields: {
  turn: string;
  question: string;
  conversation?: string;
  release?: string[];
}): Promise<string> {
  const request = new Request("http://localhost/api/assistente", {
    method: "POST",
    body: JSON.stringify({ type: "answer", ...fields }),
  });
  const response = await assistantResponse(session, request);
  return response.text();
}
void it("tells what it hid, puts it back in the answer and lets only a term through", async (context) => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  context.mock.property(process, "env", { OPENAI_API_KEY: "test-only" });
  const sent: string[] = [];
  const answer = JSON.stringify({ parts: [{ type: "text", text: "Sobre TERMO_001." }] });
  context.mock.method(globalThis, "fetch", (_url: string, init: { body: string }) => {
    sent.push(init.body);
    return Promise.resolve(catalogStream(false, { answer }));
  });
  const written: object[] = [];
  context.mock.method(answerLog, "write", (details: object) => {
    written.push(details);
  });
  const conversation = crypto.randomUUID();
  const question = "quermesse deve hoje 82 90000-1234";
  const first = await say({ turn: conversation, question });
  assert.match(
    first,
    /^\{"type":"hidden","terms":\[\{"text":"quermesse","releasable":true\},\{"text":"82 90000-1234","releasable":false\}\]\}/u,
  );
  assert.match(first, /"delta":"Sobre quermesse\."/u);
  assert.doesNotMatch(sent.join(""), /quermesse|90000/iu);

  const refused = await say({
    turn: crypto.randomUUID(),
    conversation,
    question,
    release: ["82 90000-1234"],
  });
  assert.match(refused, /\{"type":"failed","reason":"release_refused"\}\n$/u);
  assert.equal(sent.length, 1);

  const released = await say({
    turn: crypto.randomUUID(),
    conversation,
    question,
    release: ["quermesse"],
  });
  assert.doesNotMatch(released, /"text":"quermesse"/u);
  assert.match(sent.at(-1) ?? "", /quermesse deve hoje/u);
  assert.doesNotMatch(sent.at(-1) ?? "", /90000/u);

  // It stays released in this conversation, and in no other.
  await say({ turn: crypto.randomUUID(), conversation, question: "quermesse mais?" });
  assert.match(sent.at(-1) ?? "", /quermesse mais\?/u);
  assert.match(
    await say({ turn: crypto.randomUUID(), question: "quermesse?" }),
    /"text":"quermesse","releasable":true/u,
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.doesNotMatch(JSON.stringify(written), /quermesse|90000|TERMO/iu);
});

void it("answers nothing without the lists and says so in a code", async (context) => {
  await db.user.update({ where, data: { chatVersion: "LAPIS" } });
  context.mock.property(process, "env", { OPENAI_API_KEY: "test-only" });
  context.mock.method(nameLists, "read", read);
  const send = context.mock.method(globalThis, "fetch", () => Promise.reject(new Error("sent")));
  const written: { outcome?: string }[] = [];
  context.mock.method(answerLog, "write", (details: object) => {
    written.push(details);
  });
  assert.match(
    await say({ turn: crypto.randomUUID(), question: "Quantas turmas?" }),
    /\{"type":"failed","reason":"names_unavailable"\}\n$/u,
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(written[0]?.outcome, "names_unavailable");
  assert.equal(send.mock.callCount(), 0);
});
