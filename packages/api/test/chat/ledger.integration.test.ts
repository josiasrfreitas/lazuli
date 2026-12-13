import assert from "node:assert/strict";
import { after, before, beforeEach, it } from "node:test";

import { createCaller, type Context, type StaffUser } from "@lazuli/api";
import { db } from "@lazuli/db";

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
  userMessage,
} from "../support/chat-test-support.js";

const systemAdmin: StaffUser = {
  id: "00000000-0000-0000-0000-000000003651",
  name: "Chat 365 System Admin",
  email: "chat365-system-admin@example.com",
  role: "SYSTEM_ADMIN",
  isEnabled: true,
};
const NOW = new Date("2026-12-13T15:00:00Z");
const QUESTION = "Quantas matrículas tivemos por mês no último semestre?";
const SEMESTER = { startMonth: "2026-07", endMonth: "2026-12" };
const TOOL_STEP_USAGE = { input: 120, output: 30, reasoning: 10 };
const ANSWER_STEP_USAGE = { input: 200, cached: 100, output: 50 };
const COST_DIGITS = 6;
const context: Context = { db, staffUser: systemAdmin, now: NOW };

async function clean(): Promise<void> {
  await db.chatUsage.deleteMany({ where: { staffUserId: systemAdmin.id } });
}
before(async () => {
  await db.$connect();
  await db.user.upsert({ where: { id: systemAdmin.id }, create: systemAdmin, update: {} });
});
beforeEach(clean);
after(async () => {
  await clean();
  await db.user.delete({ where: { id: systemAdmin.id } });
  await db.$disconnect();
});

function ledgerRows(): ReturnType<typeof db.chatUsage.findMany> {
  return db.chatUsage.findMany({ where: { staffUserId: systemAdmin.id } });
}

void it("writes one usage row when a tool-using answer finishes and prices it per person and day", async () => {
  const model = scriptedChatModel([
    toolCallStep(SEMESTER, TOOL_STEP_USAGE),
    textStep("Foram matrículas fictícias no semestre.", ANSWER_STEP_USAGE),
  ]);
  const response = await createChatResponder({ createModel: () => model })(
    context,
    chatRequest({ messages: [userMessage(QUESTION)], modelId: "gpt-6.1-terra" }),
  );
  assert.equal(response.status, 200);
  await readUiChunks(response);

  const row = await waitForRow();
  const rows = await ledgerRows();
  assert.equal(rows.length, 1);
  assert.ok(row.durationMs >= 0);
  assert.deepEqual(
    {
      staffUserId: row.staffUserId,
      role: row.role,
      modelId: row.modelId,
      question: row.question,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      cachedInputTokens: row.cachedInputTokens,
      reasoningTokens: row.reasoningTokens,
      modelRequests: row.modelRequests,
      toolCalls: row.toolCalls,
      finishReason: row.finishReason,
      clientDisconnected: row.clientDisconnected,
    },
    {
      staffUserId: systemAdmin.id,
      role: "SYSTEM_ADMIN",
      modelId: "gpt-6.1-terra",
      question: QUESTION,
      inputTokens: 320,
      outputTokens: 80,
      cachedInputTokens: 100,
      reasoningTokens: 10,
      modelRequests: 2,
      toolCalls: [{ toolName: "enrollmentsByMonth", input: SEMESTER }],
      finishReason: "stop",
      clientDisconnected: false,
    },
  );

  const usage = await createCaller({ ...context, now: new Date() }).chat.usageByPersonDay({
    days: 1,
  });
  const mine = usage.filter((group) => group.staffUserId === systemAdmin.id);
  assert.equal(mine.length, 1);
  // gpt-6.1-terra: (220 uncached x $1 + 100 cached x $0.05 + 80 output x $5) / 1M tokens.
  assert.deepEqual(
    { ...mine[0], day: undefined },
    {
      day: undefined,
      staffUserId: systemAdmin.id,
      staffName: systemAdmin.name,
      questions: 1,
      modelRequests: 2,
      inputTokens: 320,
      cachedInputTokens: 100,
      outputTokens: 80,
      reasoningTokens: 10,
      estimatedCostUsd: 0.000625,
      unpricedQuestions: 0,
    },
  );
});

void it("totals every recorded question per person, priced by the model of each one", async () => {
  const row = {
    staffUserId: systemAdmin.id,
    role: "SYSTEM_ADMIN" as const,
    question: QUESTION,
    modelRequests: 1,
    toolCalls: [],
    durationMs: 1,
    finishReason: "stop",
  };
  await db.chatUsage.createMany({
    data: [
      // Older than the 90 days the per-day query can read: the totals have no window.
      {
        ...row,
        createdAt: new Date("2026-01-05T12:00:00Z"),
        modelId: "gpt-6-luna",
        inputTokens: 1000,
        cachedInputTokens: 400,
        outputTokens: 200,
      },
      { ...row, modelId: "gpt-6.2-sol", inputTokens: 1000, outputTokens: 200 },
      { ...row, modelId: "retired-model", inputTokens: 50, outputTokens: 5 },
    ],
  });

  const totals = await createCaller(context).chat.usageByPerson();
  const mine = totals.filter((total) => total.staffUserId === systemAdmin.id);
  assert.equal(mine.length, 1);
  // gpt-6-luna $0.000164 + gpt-6.2-sol (1000 x $2 + 200 x $10) / 1M = $0.004; retired: unpriced.
  // The sum depends on the order the database returns the groups in, so it is compared rounded.
  assert.equal(mine[0]!.estimatedCostUsd.toFixed(COST_DIGITS), "0.004164");
  assert.deepEqual(
    { ...mine[0], estimatedCostUsd: undefined },
    {
      staffUserId: systemAdmin.id,
      staffName: systemAdmin.name,
      questions: 3,
      inputTokens: 2050,
      outputTokens: 405,
      estimatedCostUsd: undefined,
      unpricedQuestions: 1,
    },
  );
});

void it("records a call refused for lack of permission with its outcome and data class", async () => {
  const model = scriptedChatModel([
    revenueCallStep(SEMESTER, TOOL_STEP_USAGE),
    textStep("Você não tem permissão para ver esse dado.", ANSWER_STEP_USAGE),
  ]);
  const response = await createChatResponder({
    createModel: () => model,
    allowSimulatedProfile: true,
  })(context, chatRequest({ messages: [userMessage(QUESTION)], viewAs: "operations" }));
  await readUiChunks(response);

  const row = await waitForRow();
  assert.deepEqual(row.toolCalls, [
    {
      toolName: "revenueByMonth",
      input: SEMESTER,
      outcome: "denied",
      dataClass: "revenue-totals",
    },
  ]);
});

void it("finishes the answer and records full usage when the client disconnects mid-stream", async () => {
  const model = scriptedChatModel([
    toolCallStep(SEMESTER, TOOL_STEP_USAGE),
    slowTextStep("Uma resposta longa o bastante para ser interrompida no meio.", ANSWER_STEP_USAGE),
  ]);
  const client = new AbortController();
  const response = await createChatResponder({ createModel: () => model })(
    context,
    chatRequest({ messages: [userMessage(QUESTION)] }, client.signal),
  );
  const reader = response.body!.getReader();
  await reader.read();
  client.abort();
  await reader.cancel();

  const row = await waitForRow();
  assert.deepEqual(
    {
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      modelRequests: row.modelRequests,
      finishReason: row.finishReason,
      clientDisconnected: row.clientDisconnected,
    },
    {
      inputTokens: 320,
      outputTokens: 80,
      modelRequests: 2,
      finishReason: "stop",
      clientDisconnected: true,
    },
  );
});

/** The row is written when the run ends, which can be after the response body closed or was cancelled. */
async function waitForRow(): Promise<Awaited<ReturnType<typeof ledgerRows>>[number]> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const [row] = await ledgerRows();
    if (row) return row;
    if (Date.now() > deadline) throw new Error("No usage row was written before the deadline");
    await new Promise((resolve) => setTimeout(resolve, SLOW_CHUNK_DELAY_MS));
  }
}
