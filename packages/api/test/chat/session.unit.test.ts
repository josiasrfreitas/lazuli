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
  toolCallStep,
  scriptedChatModel,
  textStep,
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

void it("refuses a session id that belongs to another person", async () => {
  const store = memoryChatStore();
  store.foreignSessions.add(OTHER_SESSION);
  const model = scriptedChatModel([textStep("Olá", USAGE)]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    at(SYSTEM_ADMIN),
    chatRequest({ question: QUESTION, sessionId: OTHER_SESSION }),
  );
  assert.equal(response.status, 403);
  assert.match(await response.text(), /"code":"CHAT_SESSION_FORBIDDEN"/u);
  assert.equal(model.doStreamCalls.length, 0);
});

void it("tells the browser its session and records the run without the tool's data", async () => {
  const store = memoryChatStore();
  const model = scriptedChatModel([
    toolCallStep(SEMESTER, USAGE),
    textStep("Você não tem permissão para ver esse dado.", USAGE),
  ]);
  const response = await memoryResponder(
    { createModel: () => model, allowSimulatedProfile: true },
    store,
  )(at(SYSTEM_ADMIN), chatRequest({ question: QUESTION, viewAs: "operations" }));
  const chunks = await readUiChunks(response);
  const start = chunks.find((chunk) => chunk.type === "start");
  assert.deepEqual(start?.messageMetadata, {
    sessionId: MEMORY_SESSION_ID,
    modelId: "gpt-6-luna",
    modelFallback: false,
  });

  const [turn] = store.turns;
  assert.equal(turn?.question, QUESTION);
  assert.equal(turn?.simulatedProfile, "operations");
  const record = await waitForRecord(store);
  assert.deepEqual(record.toolCalls, [
    { toolName: "receita_mensal", input: {}, dataClass: "revenue-totals", outcome: "denied" },
  ]);
  assert.equal(record.text, "Você não tem permissão para ver esse dado.");
  assert.deepEqual(record.prices, { input: 0.1, cachedInput: 0.01, output: 0.5 });

  assert.equal(record.sessionId, MEMORY_SESSION_ID);
});

void it("exposes only the weekly meter and blocked state to every role", async () => {
  const store = memoryChatStore({ offeredModelIds: ["gpt-6-luna"] });
  store.runs = fullWeek();
  const own = await readOwnUsage({ store, staffUser: ADMIN_FIXTURE, now: NOW });
  assert.deepEqual(own, {
    available: false,
    week: { fraction: 1, reached: true, resetsAt: "2026-12-21T03:00:00.000Z" },
    providers: [
      {
        provider: "openai",
        week: { fraction: 1, reached: true, resetsAt: "2026-12-21T03:00:00.000Z" },
      },
    ],
    blockedBy: "week",
  });
  assert.doesNotMatch(JSON.stringify(own), /Tokens|Usd|people|amounts/u);

  const admin = await readOwnUsage({ store, staffUser: SYSTEM_ADMIN, now: NOW });
  assert.equal(admin.blockedBy, null);
  assert.ok(!("amounts" in admin));
});

void it("honours an offered choice and reports fallback for unavailable models", async () => {
  for (const [choice, expected, modelFallback] of [
    ["gpt-6.2-sol", "gpt-6.2-sol", false],
    ["gpt-6.1-terra", "gpt-6-luna", true],
    ["unknown", "gpt-6-luna", true],
    ["", "gpt-6-luna", false],
    [undefined, "gpt-6-luna", false],
  ] as const) {
    const store = memoryChatStore();
    const asked: string[] = [];
    const response = await memoryResponder(
      {
        createModel: (id) => {
          asked.push(id);
          return greeter();
        },
      },
      store,
    )(at(SYSTEM_ADMIN), chatRequest({ question: QUESTION, modelId: choice }));
    const chunks = await readUiChunks(response);
    assert.deepEqual(asked, [expected]);
    assert.deepEqual(chunks.find((chunk) => chunk.type === "start")?.messageMetadata, {
      sessionId: MEMORY_SESSION_ID,
      modelId: expected,
      modelFallback,
    });
    const recorded = await waitForRecord(store);
    assert.equal(recorded.modelId, expected);
  }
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
    at(SYSTEM_ADMIN),
    chatRequest({ question: QUESTION }),
  );
  assert.match(await response.text(), /Olá/u);
  assert.deepEqual(attempts, ["running", "running", "finished", "finished"]);
});

void it("does not expose another person's spending through myUsage", async () => {
  const store = memoryChatStore({ offeredModelIds: ["gpt-6-luna"] });
  for (const staffUser of [ADMIN_FIXTURE, SYSTEM_ADMIN]) {
    const read = (): ReturnType<typeof readOwnUsage> =>
      readOwnUsage({ store, staffUser, now: NOW });
    store.runs = [];
    const before = await read();
    store.runs = [{ staffUserId: "other", createdAt: NOW, costUsd: 15 }];
    assert.deepEqual(await read(), before);
    store.runs = [{ staffUserId: "other", createdAt: NOW, costUsd: 75 }];
    const blocked = await read();
    assert.equal(blocked.blockedBy, staffUser.role === "SYSTEM_ADMIN" ? "month" : null);
    assert.equal(blocked.available, false);
  }
});
void it("refuses admission if the reservation cannot be persisted", async () => {
  const store = memoryChatStore();
  store.startTurn = () => Promise.reject(new Error("database unavailable"));
  const model = greeter();
  const response = await memoryResponder({ createModel: () => model }, store)(
    at(SYSTEM_ADMIN),
    chatRequest({ question: QUESTION }),
  );
  assert.equal(response.status, 503);
  assert.equal(model.doStreamCalls.length, 0);
});

void it("keeps chat available until both providers reach their monthly limit", async () => {
  const store = memoryChatStore();
  const input = { store, staffUser: SYSTEM_ADMIN, now: NOW };
  store.runs = [{ staffUserId: "other", createdAt: NOW, costUsd: 75, modelId: "gpt-6-luna" }];
  const one = await readOwnUsage(input);
  assert.equal(one.available, true);
  store.runs.push({
    staffUserId: "other",
    createdAt: NOW,
    costUsd: 100,
    modelId: "claude-opus-5-5",
  });
  const both = await readOwnUsage(input);
  assert.equal(both.available, false);
  assert.equal(both.blockedBy, "month");
});

void it("gives each offered provider its own week, in shares only", async () => {
  const store = memoryChatStore({ offeredModelIds: ["gpt-6-luna", "claude-sonnet-5-5"] });
  const read = (staffUser: StaffUser): ReturnType<typeof readOwnUsage> =>
    readOwnUsage({ store, staffUser, now: NOW });
  store.runs = [
    { staffUserId: ADMIN_FIXTURE.id, createdAt: NOW, costUsd: 30, modelId: "claude-sonnet-5-5" },
  ];
  const own = await read(ADMIN_FIXTURE);
  assert.deepEqual(
    own.providers.map(({ provider, week }) => [provider, week.fraction, week.reached]),
    [
      ["openai", 0, false],
      ["anthropic", 1, true],
    ],
  );
  assert.equal(own.available, true);
  assert.doesNotMatch(JSON.stringify(own), /Usd|amounts|people/u);
  assert.doesNotMatch(JSON.stringify(await read(SYSTEM_ADMIN)), /Usd|amounts|people/u);
});

void it("keeps a spent school month out of the providers staff receive", async () => {
  const store = memoryChatStore({ offeredModelIds: ["gpt-6-luna"] });
  store.runs = [{ staffUserId: "other", createdAt: NOW, costUsd: 75, modelId: "gpt-6-luna" }];
  const read = (staffUser: StaffUser): ReturnType<typeof readOwnUsage> =>
    readOwnUsage({ store, staffUser, now: NOW });
  const [staff, admin] = await Promise.all([read(ADMIN_FIXTURE), read(SYSTEM_ADMIN)]);
  assert.deepEqual(staff.providers, []);
  assert.equal(admin.providers.length, 1);
});
