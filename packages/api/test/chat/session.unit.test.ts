import assert from "node:assert/strict";
import { it } from "node:test";

import type { Context, StaffUser } from "@lazuli/api";

import type { CostedChatRun } from "../../src/chat/limits.js";
import type { ChatRunRecord } from "../../src/chat/store.js";
import { DEFAULT_CHAT_SETTINGS } from "../../src/chat/settings.js";
import { readOwnUsage } from "../../src/chat/usage-state.js";

import {
  chatRequest,
  memoryChatStore,
  type MemoryChatStore,
  memoryResponder,
  MEMORY_SESSION_ID,
  readUiChunks,
  revenueCallStep,
  scriptedChatModel,
  textStep,
  userMessage,
} from "../support/chat-test-support.js";
import { ADMIN_FIXTURE, contextFor } from "../support/support.js";

const SYSTEM_ADMIN: StaffUser = {
  ...ADMIN_FIXTURE,
  id: "00000000-0000-0000-0000-0000000005ad",
  role: "SYSTEM_ADMIN",
};
const NOW = new Date("2026-12-16T15:00:00Z");

const QUESTION = "Quanto faturamos por mês no último semestre?";
const SEMESTER = { startMonth: "2026-07", endMonth: "2026-12" };
const USAGE = { input: 10, output: 5 };
const OTHER_SESSION = "00000000-0000-0000-0000-0000000000ff";

function at(staffUser: StaffUser): Context {
  return { ...contextFor(staffUser), now: NOW };
}

function fullWeek(): CostedChatRun[] {
  return [{ staffUserId: ADMIN_FIXTURE.id, createdAt: NOW, costUsd: 20 }];
}

void it("refuses a question over the person's limit with the limit and its reset, before any model call", async () => {
  const store = memoryChatStore();
  store.runs = fullWeek();
  const model = scriptedChatModel([textStep("Olá", USAGE)]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    at(ADMIN_FIXTURE),
    chatRequest({ messages: [userMessage(QUESTION)] }),
  );
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), {
    code: "CHAT_LIMIT_REACHED",
    message: "Você atingiu o limite de uso do chat.",
    limit: "week",
    resetsAt: "2026-12-21T03:00:00.000Z",
  });
  assert.equal(model.doStreamCalls.length, 0);
  assert.equal(store.turns.length, 0, "a refused question opens no session");

  // A SYSTEM_ADMIN with the same usage is measured but not blocked.
  const exempt = await memoryResponder({ createModel: () => model }, store)(
    at(SYSTEM_ADMIN),
    chatRequest({ messages: [userMessage(QUESTION)] }),
  );
  assert.equal(exempt.status, 200);
});

void it("refuses a session id that belongs to another person", async () => {
  const store = memoryChatStore();
  store.foreignSessions.add(OTHER_SESSION);
  const model = scriptedChatModel([textStep("Olá", USAGE)]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    at(ADMIN_FIXTURE),
    chatRequest({ messages: [userMessage(QUESTION)], sessionId: OTHER_SESSION }),
  );
  assert.equal(response.status, 403);
  assert.match(await response.text(), /"code":"CHAT_SESSION_FORBIDDEN"/u);
  assert.equal(model.doStreamCalls.length, 0);
});

void it("tells the browser its session and records the run without the tool's data", async () => {
  const store = memoryChatStore();
  const model = scriptedChatModel([
    revenueCallStep(SEMESTER, USAGE),
    textStep("Você não tem permissão para ver esse dado.", USAGE),
  ]);
  const response = await memoryResponder(
    { createModel: () => model, allowSimulatedProfile: true },
    store,
  )(at(SYSTEM_ADMIN), chatRequest({ messages: [userMessage(QUESTION)], viewAs: "operations" }));
  const chunks = await readUiChunks(response);
  const start = chunks.find((chunk) => chunk.type === "start");
  assert.deepEqual(start?.messageMetadata, { sessionId: MEMORY_SESSION_ID });

  const [turn] = store.turns;
  assert.equal(turn?.question, QUESTION);
  assert.equal(turn?.simulatedProfile, "operations");
  const record = await waitForRecord(store);
  assert.deepEqual(record.toolCalls, [
    { toolName: "revenueByMonth", input: SEMESTER, dataClass: "revenue-totals", outcome: "denied" },
  ]);
  assert.equal(record.text, "Você não tem permissão para ver esse dado.");
  assert.deepEqual(record.prices, { input: 0.1, cachedInput: 0.01, output: 0.5 });

  assert.equal(record.sessionId, MEMORY_SESSION_ID);
});

void it("gives a regular person proportions and reset times only, and a SYSTEM_ADMIN the amounts", async () => {
  const store = memoryChatStore();
  store.runs = fullWeek();
  const own = await readOwnUsage({ store, staffUser: ADMIN_FIXTURE, now: NOW });
  assert.deepEqual(own, {
    month: { fraction: 20 / 75, reached: false, resetsAt: "2027-01-01T03:00:00.000Z" },
    week: { fraction: 1, reached: true, resetsAt: "2026-12-21T03:00:00.000Z" },
    blockedBy: "week",
    exempt: false,
    plan: { key: "luna", label: "Luna" },
  });
  assert.doesNotMatch(JSON.stringify(own), /Tokens|Usd|people|amounts/u);

  const admin = await readOwnUsage({ store, staffUser: SYSTEM_ADMIN, now: NOW });
  assert.equal(admin.blockedBy, null);
  assert.equal(admin.amounts?.month.estimatedCostUsd, 20);
  assert.equal(admin.amounts?.week.estimatedCostUsd, 0);
  assert.equal(admin.amounts?.people, 1);
});

void it("runs everyone but a SYSTEM_ADMIN on the active plan's model, whatever the browser asks", async () => {
  const asked: string[] = [];
  const store = memoryChatStore();
  const createModel = (modelId: string): ReturnType<typeof scriptedChatModel> => {
    asked.push(modelId);
    return scriptedChatModel([textStep("Olá", USAGE)]);
  };
  const body = { messages: [userMessage(QUESTION)], modelId: "gpt-6.1-terra" };
  await readUiChunks(
    await memoryResponder({ createModel }, store)(at(ADMIN_FIXTURE), chatRequest(body)),
  );
  const recorded = await waitForRecord(store);
  assert.equal(recorded.modelId, "gpt-6-luna");
  assert.equal(recorded.planKey, "luna");

  // A SYSTEM_ADMIN may pick another model in the lab; the run is recorded with the real model.
  const lab = memoryChatStore();
  await readUiChunks(
    await memoryResponder({ createModel }, lab)(at(SYSTEM_ADMIN), chatRequest(body)),
  );
  const labRun = await waitForRecord(lab);
  assert.equal(labRun.modelId, "gpt-6.1-terra");
  assert.equal(labRun.planKey, "luna");
  assert.deepEqual(asked, ["gpt-6-luna", "gpt-6.1-terra"]);
});

void it("switching the active plan changes the model of the next question", async () => {
  const plans = DEFAULT_CHAT_SETTINGS.plans;
  const createModel = greeter;
  const onLuna = memoryChatStore({ plans, activePlanKey: "luna" });

  const allowed = await memoryResponder({ createModel }, onLuna)(
    at(ADMIN_FIXTURE),
    chatRequest({ messages: [userMessage(QUESTION)] }),
  );
  assert.equal(allowed.status, 200);
  await readUiChunks(allowed);
  const lunaRun = await waitForRecord(onLuna);
  assert.equal(lunaRun.modelId, "gpt-6-luna");

  const onSol = memoryChatStore({ plans, activePlanKey: "sol" });

  await readUiChunks(
    await memoryResponder({ createModel }, onSol)(
      at(ADMIN_FIXTURE),
      chatRequest({ messages: [userMessage(QUESTION)] }),
    ),
  );
  const solRun = await waitForRecord(onSol);
  assert.deepEqual([solRun.modelId, solRun.planKey], ["gpt-6.2-sol", "sol"]);
});

function greeter(): ReturnType<typeof scriptedChatModel> {
  return scriptedChatModel([textStep("Olá", USAGE)]);
}

async function waitForRecord(store: MemoryChatStore): Promise<ChatRunRecord> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const [record] = store.records;
    if (record) return record;
    if (Date.now() > deadline) throw new Error("No run was recorded before the deadline");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

void it("retries each failed write once without interrupting the answer", async () => {
  const store = memoryChatStore();
  const attempts: string[] = [];
  store.recordRun = (run) => {
    attempts.push(run.status);
    return Promise.reject(new Error("write unavailable"));
  };
  const response = await memoryResponder({ createModel: greeter }, store)(
    at(ADMIN_FIXTURE),
    chatRequest({ messages: [userMessage(QUESTION)] }),
  );
  assert.match(await response.text(), /Olá/u);
  assert.deepEqual(attempts, ["running", "running", "running", "running", "finished", "finished"]);
});
