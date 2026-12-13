import assert from "node:assert/strict";
import { it } from "node:test";

import type { Context, StaffUser } from "@lazuli/api";

import type { CostedChatRun } from "../../src/chat/limits.js";
import type { ChatRunRecord } from "../../src/chat/store.js";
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
const HOUR_MS = 3_600_000;
const QUESTION = "Quanto faturamos por mês no último semestre?";
const SEMESTER = { startMonth: "2026-07", endMonth: "2026-12" };
const USAGE = { input: 10, output: 5 };
const OTHER_SESSION = "00000000-0000-0000-0000-0000000000ff";

function at(staffUser: StaffUser): Context {
  return { ...contextFor(staffUser), now: NOW };
}

/** A window opened an hour ago that already holds the whole default 5-hour limit. */
function fullWindow(): CostedChatRun[] {
  const windowStartedAt = new Date(NOW.getTime() - HOUR_MS);
  return [{ createdAt: windowStartedAt, windowStartedAt, tokens: 100_000, costUsd: 0.01 }];
}

void it("refuses a question over the person's limit with the limit and its reset, before any model call", async () => {
  const store = memoryChatStore();
  store.runs = fullWindow();
  const model = scriptedChatModel([textStep("Olá", USAGE)]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    at(ADMIN_FIXTURE),
    chatRequest({ messages: [userMessage(QUESTION)] }),
  );
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), {
    code: "CHAT_LIMIT_REACHED",
    message: "Você atingiu o limite de uso do chat.",
    limit: "window",
    resetsAt: "2026-12-16T19:00:00.000Z",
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
  assert.deepEqual(record.windowStartedAt, NOW);
  assert.equal(record.sessionId, MEMORY_SESSION_ID);
});

void it("gives a regular person proportions and reset times only, and a SYSTEM_ADMIN the amounts", async () => {
  const store = memoryChatStore();
  store.runs = fullWindow();
  const own = await readOwnUsage({ store, staffUser: ADMIN_FIXTURE, now: NOW });
  assert.deepEqual(own, {
    window: { fraction: 1, reached: true, resetsAt: "2026-12-16T19:00:00.000Z" },
    week: { fraction: 0.1, reached: false, resetsAt: "2026-12-21T03:00:00.000Z" },
    blockedBy: "window",
    exempt: false,
  });
  assert.doesNotMatch(JSON.stringify(own), /Tokens|Usd|100000/u);

  const admin = await readOwnUsage({ store, staffUser: SYSTEM_ADMIN, now: NOW });
  assert.equal(admin.blockedBy, null);
  assert.deepEqual(admin.amounts?.window, {
    usedTokens: 100_000,
    limitTokens: 100_000,
    estimatedCostUsd: 0.01,
  });
});

async function waitForRecord(store: MemoryChatStore): Promise<ChatRunRecord> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const [record] = store.records;
    if (record) return record;
    if (Date.now() > deadline) throw new Error("No run was recorded before the deadline");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
