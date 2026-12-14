import assert from "node:assert/strict";
import { after, before, beforeEach, it } from "node:test";

import { MockLanguageModelV4 } from "ai/test";
import { createCaller, type Context, type StaffUser } from "@lazuli/api";
import { db } from "@lazuli/db";

import { readDailyAllowance } from "../../src/chat/allowance.js";
import { DEFAULT_CHAT_SETTINGS, readChatSettings } from "../../src/chat/settings.js";
import { createChatResponder } from "../../src/chat/transport.js";
import {
  chatRequest,
  readUiChunks,
  revenueCallStep,
  scriptedChatModel,
  SLOW_CHUNK_DELAY_MS,
  slowTextStep,
  textStep,
  toolCallStep,
} from "../support/chat-test-support.js";

const systemAdmin: StaffUser = {
  id: "00000000-0000-0000-0000-000000003651",
  name: "Chat 365 System Admin",
  email: "chat365-system-admin@example.com",
  role: "SYSTEM_ADMIN",
  isEnabled: true,
};
const otherAdmin: StaffUser = {
  id: "00000000-0000-0000-0000-000000003652",
  name: "Chat 365 Admin",
  email: "chat365-admin@example.com",
  role: "ADMIN",
  isEnabled: true,
};
const PEOPLE = [systemAdmin.id, otherAdmin.id];
const NOW = new Date("2026-12-13T15:00:00Z");
const QUESTION = "Quantas matrículas tivemos por mês no último semestre?";
const SEMESTER = { startMonth: "2026-07", endMonth: "2026-12" };
const TOOL_STEP_USAGE = { input: 120, output: 30, reasoning: 10 };
const ANSWER_STEP_USAGE = { input: 200, cached: 100, output: 50 };
const COST_DIGITS = 6;
const context: Context = { db, staffUser: systemAdmin, now: NOW };

async function clean(): Promise<void> {
  const where = { staffUserId: { in: PEOPLE } };
  await db.chatUsage.deleteMany({ where });
  await db.chatToolCall.deleteMany({ where: { message: { session: where } } });
  await db.chatMessage.deleteMany({ where: { session: where } });
  await db.chatSession.deleteMany({ where });
}
before(async () => {
  await db.$connect();
  for (const person of [systemAdmin, otherAdmin])
    await db.user.upsert({ where: { id: person.id }, create: person, update: {} });
});
beforeEach(clean);
after(async () => {
  await clean();
  await db.user.deleteMany({ where: { id: { in: PEOPLE } } });
  await db.$disconnect();
});

async function ask(input: {
  steps: Parameters<typeof scriptedChatModel>[0];
  body: object;
  as?: Context;
}): Promise<{ status: number; sessionId: string | undefined }> {
  const model = scriptedChatModel(input.steps);
  const response = await createChatResponder({
    isConfigured: () => true,
    createModel: () => model,
    allowSimulatedProfile: true,
  })(input.as ?? context, chatRequest(input.body));
  if (response.status !== 200) return { status: response.status, sessionId: undefined };
  const chunks = await readUiChunks(response);
  const sessionId = chunks.find((chunk) => chunk.type === "start")?.messageMetadata?.sessionId;
  return { status: response.status, sessionId };
}

void it("records the session, the question, the answer with its tool calls, and the usage with prices", async () => {
  const { sessionId } = await ask({
    steps: [
      toolCallStep(SEMESTER, { ...TOOL_STEP_USAGE, written: 10 }),
      textStep("Foram matrículas fictícias no semestre.", { ...ANSWER_STEP_USAGE, written: 30 }),
    ],
    body: { question: QUESTION, modelId: "gpt-6.2-sol" },
  });
  const [usage] = await waitForUsage(1);
  assert.equal(usage?.status, "finished");
  const session = await db.chatSession.findUniqueOrThrow({
    where: { id: sessionId ?? "" },
    include: { messages: { orderBy: { position: "asc" }, include: { toolCalls: true } } },
  });
  assert.deepEqual(
    {
      staffUserId: session.staffUserId,
      role: session.role,
      simulatedProfile: session.simulatedProfile,
      client: session.client,
      title: session.title,
    },
    {
      staffUserId: systemAdmin.id,
      role: "SYSTEM_ADMIN",
      simulatedProfile: null,
      client: "APP",
      title: null,
    },
  );
  assert.deepEqual(
    session.messages.map((message) => [message.position, message.role, message.text]),
    [
      [0, "USER", QUESTION],
      [1, "ASSISTANT", "Foram matrículas fictícias no semestre."],
    ],
  );
  assert.deepEqual(
    session.messages[1]!.toolCalls.map((call) => [
      call.toolName,
      call.input,
      call.dataClass,
      call.outcome,
    ]),
    [["enrollmentsByMonth", SEMESTER, null, "OK"]],
  );
  assert.ok(usage);
  assert.deepEqual(
    {
      sessionId: usage.sessionId,
      messageId: usage.messageId,
      modelId: usage.modelId,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cachedInputTokens: usage.cachedInputTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
      reasoningTokens: usage.reasoningTokens,
      modelRequests: usage.modelRequests,
      finishReason: usage.finishReason,
      prices: [
        usage.inputUsdPerMillion,
        usage.cachedInputUsdPerMillion,
        usage.outputUsdPerMillion,
      ].map(Number),
    },
    {
      sessionId,
      messageId: session.messages[1]!.id,
      modelId: "gpt-6.2-sol",
      inputTokens: 320,
      outputTokens: 80,
      cachedInputTokens: 100,
      cacheWriteTokens: 40,
      reasoningTokens: 10,
      modelRequests: 2,
      finishReason: "stop",
      prices: [2, 0.1, 10],
    },
  );

  const perDay = await createCaller({ ...context, now: new Date() }).chat.usageByPersonDay({
    days: 30,
  });
  const mine = perDay.filter((group) => group.staffUserId === systemAdmin.id);
  // gpt-6.2-sol: (180 regular x $2 + 40 writes x $2.50 + 100 reads x $0.1 + 80 output x $10) / 1M tokens.
  assert.equal(mine.length, 1);
  assert.equal(mine[0]!.estimatedCostUsd.toFixed(COST_DIGITS), "0.001270");
  assert.equal(mine[0]!.questions, 1);
});

void it("records a refused call as denied, keeps no data, and appends a follow-up to the same session", async () => {
  const first = await ask({
    steps: [
      revenueCallStep(SEMESTER, TOOL_STEP_USAGE),
      textStep("Sem permissão.", ANSWER_STEP_USAGE),
    ],
    body: { question: QUESTION, viewAs: "operations" },
  });
  await waitForUsage(1);
  const followUp = await ask({
    steps: [textStep("Continua sem permissão.", ANSWER_STEP_USAGE)],
    body: {
      question: "E em agosto?",
      viewAs: "operations",
      sessionId: first.sessionId,
    },
  });
  await waitForUsage(2);
  assert.equal(followUp.sessionId, first.sessionId);

  const messages = await db.chatMessage.findMany({
    where: { sessionId: first.sessionId ?? "" },
    orderBy: { position: "asc" },
    include: { toolCalls: true },
  });
  assert.deepEqual(
    messages.map((message) => message.position),
    [0, 1, 2, 3],
  );
  const [refused] = messages[1]!.toolCalls;
  assert.deepEqual(
    {
      toolName: refused?.toolName,
      input: refused?.input,
      dataClass: refused?.dataClass,
      outcome: refused?.outcome,
    },
    { toolName: "revenueByMonth", input: SEMESTER, dataClass: "revenue-totals", outcome: "DENIED" },
  );
  const session = await db.chatSession.findUniqueOrThrow({ where: { id: first.sessionId ?? "" } });
  assert.equal(session.simulatedProfile, "operations");

  // Changing the simulated profile starts a new session even with the same id.
  const narrower = await ask({
    steps: [textStep("Certo.", ANSWER_STEP_USAGE)],
    body: { question: QUESTION, viewAs: "admin", sessionId: first.sessionId },
  });
  assert.notEqual(narrower.sessionId, first.sessionId);
  await waitForUsage(3);
});

void it("refuses another person's session id and starts a new session for an unknown one", async () => {
  const mine = await ask({
    steps: [textStep("Certo.", ANSWER_STEP_USAGE)],
    body: { question: QUESTION },
  });
  await waitForUsage(1);

  const theirs = await ask({
    steps: [textStep("Certo.", ANSWER_STEP_USAGE)],
    body: { question: QUESTION, sessionId: mine.sessionId },
    as: { db, staffUser: otherAdmin, now: NOW },
  });
  assert.equal(theirs.status, 403);
  assert.equal(await db.chatMessage.count({ where: { sessionId: mine.sessionId ?? "" } }), 2);

  const unknown = "00000000-0000-0000-0000-00000000dead";
  const fresh = await ask({
    steps: [textStep("Certo.", ANSWER_STEP_USAGE)],
    body: { question: QUESTION, sessionId: unknown },
  });
  assert.equal(fresh.status, 200);
  assert.notEqual(fresh.sessionId, unknown);
  await waitForUsage(2);
});

void it("finishes the answer and records full usage when the client disconnects mid-stream", async () => {
  const model = scriptedChatModel([
    toolCallStep(SEMESTER, TOOL_STEP_USAGE),
    slowTextStep("Uma resposta longa o bastante para ser interrompida no meio.", ANSWER_STEP_USAGE),
  ]);
  const client = new AbortController();
  const response = await createChatResponder({
    isConfigured: () => true,
    createModel: () => model,
  })(context, chatRequest({ question: QUESTION }, client.signal));
  const reader = response.body!.getReader();
  await reader.read();
  client.abort();
  await reader.cancel();

  const [row] = await waitForUsage(1);
  assert.equal(row?.status, "disconnected");
  assert.deepEqual(
    [
      row?.inputTokens,
      row?.outputTokens,
      row?.modelRequests,
      row?.finishReason,
      row?.clientDisconnected,
    ],
    [320, 80, 2, "stop", true],
  );
});

void it("lists a person's sessions with their questions and tool calls, page by page", async () => {
  for (const question of ["Primeira pergunta", "Segunda pergunta"]) {
    await ask({
      steps: [toolCallStep(SEMESTER, TOOL_STEP_USAGE), textStep("Certo.", ANSWER_STEP_USAGE)],
      body: { question: question },
    });
  }
  await waitForUsage(2);
  const caller = createCaller(context);
  const first = await caller.chat.sessions({ staffUserId: systemAdmin.id, limit: 1 });
  assert.equal(first.items.length, 1);
  assert.ok(first.nextCursor);
  const second = await caller.chat.sessions({
    staffUserId: systemAdmin.id,
    limit: 1,
    cursor: first.nextCursor,
  });
  assert.equal(second.nextCursor, null);
  const questions = [...first.items, ...second.items].map((session) => session.messages[0]?.text);
  assert.deepEqual(questions.toSorted(), ["Primeira pergunta", "Segunda pergunta"]);
  assert.deepEqual(first.items[0]!.messages[1]!.toolCalls, [
    { toolName: "enrollmentsByMonth", input: SEMESTER, dataClass: null, outcome: "OK" },
  ]);
});

void it("counts the complimentary allowance from 00:00 UTC", async () => {
  const session = await db.chatSession.create({
    data: { staffUserId: systemAdmin.id, role: "SYSTEM_ADMIN" },
  });
  const today = new Date("2026-01-05T00:00:00Z");
  for (const [position, createdAt] of [new Date("2026-01-04T23:59:59Z"), today, today].entries()) {
    const message = await db.chatMessage.create({
      data: { sessionId: session.id, position, role: "ASSISTANT", text: "" },
    });
    await db.chatUsage.create({
      data: {
        staffUserId: systemAdmin.id,
        sessionId: session.id,
        messageId: message.id,
        modelId: "gpt-6-luna",
        sharedTraffic: position !== 2,
        inputTokens: 1000,
        outputTokens: 0,
        modelRequests: 1,
        durationMs: 1,
        finishReason: "stop",
        createdAt,
      },
    });
  }
  const meter = await readDailyAllowance(db, {
    settings: { ...DEFAULT_CHAT_SETTINGS, complimentaryLargerDailyTokens: 999 },
    now: new Date("2026-01-05T00:00:01Z"),
  });
  // Only the run at 00:00 UTC counts; the one a second earlier belongs to the previous day.
  const larger = meter.groups.find((group) => group.group === "larger");
  assert.equal(meter.utcDay, "2026-01-05");
  assert.equal(larger?.usedTokens, 1000);
  assert.equal(larger.over, true);
  assert.equal(larger.usedCostUsd, 0.002);
});

void it("starts with the December 2026 override and keeps the owner’s decision to clear it", async () => {
  const where = { id: "singleton" };
  const previous = await db.chatSettings.findUnique({ where });
  const admin = createCaller(context);
  try {
    if (previous) await db.chatSettings.delete({ where });
    const initial = await admin.chat.readSettings();
    assert.equal(initial.overrideMonth, "2026-12");
    assert.equal(initial.overridePoolUsd, 75);
    await admin.chat.saveSettings(initial);
    const persisted = await db.chatSettings.findUniqueOrThrow({ where });
    assert.equal(persisted.overrideMonth, "2026-12");
    assert.equal(Number(persisted.overridePoolUsd), 75);
    await admin.chat.saveSettings({ ...initial, overrideMonth: null, overridePoolUsd: null });
    const cleared = await admin.chat.readSettings();
    assert.equal(cleared.overrideMonth, null);
    assert.equal(cleared.overridePoolUsd, null);
  } finally {
    await db.chatSettings.deleteMany({ where });
    if (previous) await db.chatSettings.create({ data: previous });
  }
});
void it("rejects teacher grants while allowing staff usage and enforces the monthly stop for SYSTEM_ADMIN", async () => {
  const previous = await db.chatSettings.findUnique({ where: { id: "singleton" } });

  const teacher: StaffUser = {
    ...otherAdmin,
    id: "00000000-0000-0000-0000-000000003653",
    role: "TEACHER",
  };
  const admin = createCaller(context);
  try {
    const saved = await admin.chat.saveSettings({
      ...DEFAULT_CHAT_SETTINGS,
      allowedRoles: ["SYSTEM_ADMIN", "ADMIN", "ADMIN", "COORDINATOR"],
      monthlyPoolUsd: 55.25,
      defaultModelId: "gpt-6.2-sol",
    });
    assert.deepEqual(saved.allowedRoles, ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR"]);
    assert.equal(saved.defaultModelId, "gpt-6.2-sol");
    assert.equal(saved.monthlyPoolUsd, 55.25);
    assert.equal(saved.updatedByName, systemAdmin.name);
    await assert.rejects(
      admin.chat.saveSettings({ ...DEFAULT_CHAT_SETTINGS, defaultModelId: "gpt-6.1-terra" }),
      { code: "BAD_REQUEST" },
    );

    const asTeacher = createCaller({ db, staffUser: teacher, now: NOW });
    await db.user.create({ data: { ...teacher, email: "chat365-teacher@example.com" } });
    await asTeacher.chat.status();
    await assert.rejects(
      admin.chat.saveSettings({ ...DEFAULT_CHAT_SETTINGS, allowedUserIds: [teacher.id] }),
      { code: "BAD_REQUEST" },
    );
    const own = await asTeacher.chat.myUsage();
    assert.ok(!("amounts" in own));
    await admin.chat.saveSettings(DEFAULT_CHAT_SETTINGS);
    const options = await asTeacher.chat.models();
    assert.deepEqual(options, [
      { id: "gpt-6-luna", multiplier: 1 },
      { id: "gpt-6.2-sol", multiplier: 20 },
    ]);
    assert.doesNotMatch(JSON.stringify(options), /price|usd/iu);
    const values = { ...DEFAULT_CHAT_SETTINGS, allowedRoles: [], allowedUserIds: PEOPLE };
    await admin.chat.saveSettings(values);
    const initial = await admin.chat.readSettings();
    assert.ok(initial.amounts);
    await db.user.update({ where: { id: otherAdmin.id }, data: { isEnabled: false } });
    const reduced = await admin.chat.readSettings();
    assert.equal(reduced.amounts?.people, initial.amounts.people - 1);
    assert.ok(reduced.amounts && reduced.amounts.week.limitUsd > initial.amounts.week.limitUsd);
    await db.user.update({ where: { id: otherAdmin.id }, data: { isEnabled: true } });
    const body = { question: QUESTION };
    await admin.chat.saveSettings({ ...values, overridePoolUsd: 1 });
    await ask({
      steps: [textStep("Certo.", { input: 0, output: 100_000 })],
      body: { ...body, modelId: "gpt-6.2-sol" },
    });
    await waitForUsage(1);
    const response = await createChatResponder({
      isConfigured: () => true,
      createModel: () => scriptedChatModel([]),
    })(context, chatRequest(body));
    assert.equal(response.status, 429);
    assert.deepEqual(await response.json(), {
      code: "CHAT_LIMIT_REACHED",
      message: "A escola atingiu o limite mensal do chat.",
      limit: "month",
      resetsAt: "2027-01-01T03:00:00.000Z",
    });
  } finally {
    await db.user.deleteMany({ where: { id: teacher.id } });
    await db.user.update({ where: { id: otherAdmin.id }, data: { isEnabled: true } });
    await (previous === null
      ? db.chatSettings.deleteMany({ where: { id: "singleton" } })
      : db.chatSettings.update({
          where: { id: "singleton" },
          data: previous,
        }));
  }
});

void it("records the default model when no model was selected", async () => {
  await ask({
    steps: [textStep("Certo.", ANSWER_STEP_USAGE)],
    body: { question: QUESTION },
  });
  const [row] = await waitForUsage(1);
  const settings = await readChatSettings(db);
  assert.equal(row?.modelId, settings.defaultModelId);
});

function usageRows(): ReturnType<typeof db.chatUsage.findMany> {
  return db.chatUsage.findMany({
    where: { staffUserId: systemAdmin.id },
    orderBy: { createdAt: "asc" },
  });
}

/** Rows are finalized when the run ends, which can be after the response body closed. */
async function waitForUsage(count: number): Promise<Awaited<ReturnType<typeof usageRows>>> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const rows = await usageRows();
    if (rows.length >= count && rows.every((row) => row.status !== "running")) return rows;
    if (Date.now() > deadline) throw new Error(`Expected ${count} usage rows before the deadline`);
    await new Promise((resolve) => setTimeout(resolve, SLOW_CHUNK_DELAY_MS));
  }
}

void it("counts the running answer and keeps the first step when the second throws", async () => {
  let calls = 0;
  const snapshots: (string | number | undefined)[][] = [];
  const model = new MockLanguageModelV4({
    doStream: async () => {
      calls += 1;
      const [row] = await usageRows();
      const usage = await createCaller(context).chat.readSettings();
      assert.equal(Number(row?.reservedUsd), calls === 1 ? 0.0096 : 0.0072);
      snapshots.push([
        row?.status,
        row?.inputTokens,
        row?.outputTokens,
        usage.amounts?.week.estimatedCostUsd,
      ]);
      if (calls === 1) return toolCallStep(SEMESTER, TOOL_STEP_USAGE);
      throw new Error("second step failed");
    },
  });
  const response = await createChatResponder({
    isConfigured: () => true,
    createModel: () => model,
  })(context, chatRequest({ question: QUESTION, modelId: "gpt-6-luna" }));
  await readUiChunks(response);
  const [row] = await waitForUsage(1);
  assert.deepEqual(snapshots, [
    ["running", 0, 0, 0],
    ["running", 120, 30, 0.000027],
  ]);
  assert.equal(Number(row?.reservedUsd), 0);
  assert.deepEqual([row?.status, row?.inputTokens, row?.outputTokens], ["failed", 120, 30]);
});

void it("admits only one of two concurrent Luna answers under a one-cent school cap", async () => {
  const where = { id: "singleton" };
  const previous = await db.chatSettings.findUnique({ where });
  try {
    await createCaller(context).chat.saveSettings({
      ...DEFAULT_CHAT_SETTINGS,
      monthlyPoolUsd: 0.01,
      overrideMonth: null,
      overridePoolUsd: null,
    });
    const send = (): ReturnType<typeof ask> =>
      ask({
        steps: [slowTextStep("Uma resposta em andamento.", { input: 70_000, output: 10 })],
        body: { question: QUESTION },
      });
    const answers = await Promise.all([send(), send()]);
    assert.deepEqual(answers.map((answer) => answer.status).toSorted(), [200, 429]);
    const rows = await waitForUsage(1);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.inputTokens, 70_000);
    const blocked = await send();
    assert.equal(blocked.status, 429);
    assert.equal(await db.chatSession.count({ where: { staffUserId: systemAdmin.id } }), 1);
  } finally {
    await db.chatSettings.deleteMany({ where });
    if (previous) await db.chatSettings.create({ data: previous });
  }
});

void it("keeps the allowance disabled and refuses sharing without a separate project key", async (testContext) => {
  testContext.mock.property(process, "env", { OPENAI_SHARED_TRAFFIC_API_KEY: "" });
  const caller = createCaller(context);
  assert.deepEqual(await caller.chat.dailyAllowance(), { enabled: false });
  await assert.rejects(caller.chat.saveSettings({ ...DEFAULT_CHAT_SETTINGS, shareTraffic: true }), {
    code: "BAD_REQUEST",
  });
});

void it("rebuilds the last six stored turns as text only", async () => {
  let sessionId: string | undefined;
  for (let index = 1; index <= 7; index++) {
    const answer = await ask({
      steps: [
        toolCallStep(SEMESTER, TOOL_STEP_USAGE),
        textStep("Resposta " + index, ANSWER_STEP_USAGE),
      ],
      body: { question: "Pergunta " + index, sessionId },
    });
    sessionId = answer.sessionId;
    await waitForUsage(index);
  }
  const model = scriptedChatModel([textStep("Fim", ANSWER_STEP_USAGE)]);
  const response = await createChatResponder({
    isConfigured: () => true,
    createModel: () => model,
  })(context, chatRequest({ question: "Última", sessionId }));
  await readUiChunks(response);
  const prompt = JSON.stringify(model.doStreamCalls[0]?.prompt);
  assert.doesNotMatch(prompt, /Pergunta 1|Resposta 1|tool-result|studentName/u);
  assert.match(prompt, /Pergunta 2/u);
  assert.match(prompt, /Resposta 7/u);
  await waitForUsage(8);
});
