import assert from "node:assert/strict";
import { it } from "node:test";

import type { Context, StaffUser } from "@lazuli/api";

import { chatAccessFor, NO_CHAT_ACCESS, type ChatAccess } from "../../src/chat/access.js";

import {
  createChatTools,
  CHAT_TOOL_DATA_CLASS,
  restrictedRead,
  revenueModelOutput,
} from "../../src/chat/tools.js";

import {
  chatRequest,
  memoryChatStore,
  memoryResponder,
  readUiChunks,
  scriptedChatModel,
  revenueCallStep,
  toolCallStep,
  textStep,
} from "../support/chat-test-support.js";
import { contextFor, TEACHER_FIXTURE } from "../support/support.js";

const SYSTEM_ADMIN: StaffUser = {
  id: "00000000-0000-0000-0000-0000000005ad",
  name: "Administradora do Sistema de Teste",
  email: "system-admin@example.com",
  role: "SYSTEM_ADMIN",
  isEnabled: true,
};
const NOW = new Date("2026-12-13T15:00:00Z");
const QUESTION = "Quanto faturamos por mês no último semestre?";
const SEMESTER = { startMonth: "2026-07", endMonth: "2026-12" };
const USAGE = { input: 10, output: 5 };
const FULL_ACCESS: ChatAccess = { allows: () => true };

/** Stands in for the database: these tests observe what reaches the model and the browser. */
function systemAdminContext(): Context {
  const db = { chatUsage: { create: () => Promise.resolve({}) } };
  return { db: db as object as Context["db"], staffUser: SYSTEM_ADMIN, now: NOW };
}

function allowed(role: StaffUser["role"], viewAs?: Parameters<typeof chatAccessFor>[1]): boolean {
  return chatAccessFor({ role }, viewAs).allows("revenue-totals");
}

void it("declares the data class of each tool beside its definition", () => {
  assert.deepEqual(CHAT_TOOL_DATA_CLASS, {
    enrollmentsByMonth: null,
    revenueByMonth: "revenue-totals",
  });
});

void it("returns the typed refusal without running the read when the capability is missing", () => {
  let reads = 0;
  const read = (): { amountCents: number } => {
    reads += 1;
    return { amountCents: 123 };
  };

  const refused = restrictedRead({ dataClass: "revenue-totals", access: NO_CHAT_ACCESS, read });
  assert.deepEqual(refused(SEMESTER), {
    status: "denied",
    dataClass: "revenue-totals",
  });
  assert.equal(reads, 0);

  const granted = restrictedRead({ dataClass: "revenue-totals", access: FULL_ACCESS, read });
  assert.deepEqual(granted(SEMESTER), {
    status: "ok",
    amountCents: 123,
  });
  assert.equal(reads, 1);
});

void it("tells the model only that a refused read lacked permission, without any number", () => {
  const forModel = revenueModelOutput({ status: "denied", dataClass: "revenue-totals" });
  assert.deepEqual(forModel, { status: "denied", reason: "missing-permission" });
  assert.doesNotMatch(JSON.stringify(forModel), /\d/u);
});

void it("lets a simulated profile only narrow the access of a real SYSTEM_ADMIN", () => {
  assert.equal(allowed("SYSTEM_ADMIN"), true);
  assert.equal(allowed("SYSTEM_ADMIN", "dev"), true);
  assert.equal(allowed("SYSTEM_ADMIN", "admin"), true);
  assert.equal(allowed("SYSTEM_ADMIN", "restricted-admin"), false);
  assert.equal(allowed("SYSTEM_ADMIN", "operations"), false);
  // Any other identity keeps its own access: a simulated profile neither grants nor narrows.
  assert.equal(allowed("ADMIN"), true);
  assert.equal(allowed("ADMIN", "operations"), true);
  for (const role of ["SECRETARY", "TEACHER", "COORDINATOR"] as const) {
    assert.equal(allowed(role), false);
    assert.equal(allowed(role, "dev"), false);
    assert.equal(allowed(role, "admin"), false);
  }
});

void it("refuses a teacher even with an individual grant and simulated profile", async () => {
  const store = memoryChatStore({ allowedUserIds: [TEACHER_FIXTURE.id] });
  const model = scriptedChatModel([
    revenueCallStep(SEMESTER, USAGE),
    textStep("Você não tem permissão para ver esse dado.", USAGE),
  ]);
  const response = await memoryResponder(
    { createModel: () => model, allowSimulatedProfile: true },
    store,
  )(contextFor(TEACHER_FIXTURE), chatRequest({ question: QUESTION, viewAs: "dev" }));
  assert.equal(response.status, 403);
  assert.equal(model.doStreamCalls.length, 0);
});

void it("rejects a simulated profile that is not in the lab's list", async () => {
  const response = await memoryResponder({
    createModel: () => scriptedChatModel([textStep("Olá", USAGE)]),
    allowSimulatedProfile: true,
  })(systemAdminContext(), chatRequest({ question: QUESTION, viewAs: "owner" }));
  assert.equal(response.status, 400);
});

void it("sends the refusal to the interface as a result and only the bare fact to the model", async () => {
  const model = scriptedChatModel([
    revenueCallStep(SEMESTER, USAGE),
    textStep("Você não tem permissão para ver dados de faturamento.", USAGE),
  ]);
  const response = await memoryResponder({
    createModel: () => model,
    allowSimulatedProfile: true,
  })(systemAdminContext(), chatRequest({ question: QUESTION, viewAs: "restricted-admin" }));
  const chunks = await readUiChunks(response);

  const toolOutput = chunks.find((chunk) => chunk.type === "tool-output-available");
  assert.deepEqual(toolOutput?.output, { status: "denied", dataClass: "revenue-totals" });
  assert.equal(
    chunks.some((chunk) => chunk.type === "tool-output-error"),
    false,
    "a refusal is a result, not an error",
  );

  // Every profile is offered the same tools: the refusal happens at call time.
  assert.deepEqual(
    model.doStreamCalls[0]!.tools?.map((offered) => offered.name),
    ["enrollmentsByMonth", "revenueByMonth"],
  );
  const toolMessage = model.doStreamCalls[1]!.prompt.find((message) => message.role === "tool");
  assert.ok(toolMessage, "the follow-up request carries the tool result");
  const [result] = toolMessage.content;
  assert.equal(result?.type, "tool-result");
  assert.deepEqual(result.output, {
    type: "json",
    value: { status: "denied", reason: "missing-permission" },
  });
  assert.doesNotMatch(JSON.stringify(result.output), /\d|Cents/u);
});

void it("answers with the revenue when the profile has the capability, and ignores the profile outside the lab", async () => {
  for (const dependencies of [
    { allowSimulatedProfile: true, viewAs: "admin" },
    // A responder that is not the lab's never honours "Ver como": the real identity decides.
    { allowSimulatedProfile: false, viewAs: "restricted-admin" },
  ]) {
    const model = scriptedChatModel([
      revenueCallStep(SEMESTER, USAGE),
      textStep("O faturamento fictício do semestre está no gráfico.", USAGE),
    ]);
    const response = await memoryResponder({
      createModel: () => model,
      allowSimulatedProfile: dependencies.allowSimulatedProfile,
    })(systemAdminContext(), chatRequest({ question: QUESTION, viewAs: dependencies.viewAs }));
    const chunks = await readUiChunks(response);
    const output = chunks.find((chunk) => chunk.type === "tool-output-available")?.output;
    assert.equal(output?.status, "ok");
    assert.equal(output?.months.length, 6);
  }
});

void it("suppresses small enrollment groups and projects only approved tool fields", async () => {
  const { enrollmentAggregate } = await import("../../src/chat/fictitious-enrollments.js");
  const small = {
    ...SEMESTER,
    fictitious: true as const,
    months: [{ month: "2026-08", enrollments: 2, extra: "private" }],
    total: 2,
    rows: [],
  };
  assert.doesNotMatch(JSON.stringify(enrollmentAggregate(small)), /private|:2\b/u);
  const mixed = {
    ...small,
    total: 10,
    months: [...small.months, { month: "2026-09", enrollments: 8 }],
  };
  assert.doesNotMatch(JSON.stringify(enrollmentAggregate(mixed)), /private|:2\b|:8\b/u);
  const result = {
    ...SEMESTER,
    status: "ok" as const,
    fictitious: true as const,
    expectedCents: 10,
    receivedCents: 8,
    extra: "private",
    months: [{ month: "2026-07", expectedCents: 10, receivedCents: 8, extra: "private" }],
  };
  assert.doesNotMatch(JSON.stringify(revenueModelOutput(result)), /private|:10\b|:8\b/u);
});

void it("registers exactly the model tools reviewed as read-only", () => {
  const readOnlyTools = {
    enrollmentsByMonth: "read-only",
    revenueByMonth: "read-only",
  } satisfies Record<keyof ReturnType<typeof createChatTools>, "read-only">;
  const tools = createChatTools({
    today: "2026-12-13",
    access: FULL_ACCESS,
    readTool: memoryChatStore().readTool,
  });
  assert.deepEqual(Object.keys(tools).toSorted(), Object.keys(readOnlyTools).toSorted());
});

void it("routes each registered execution through the tool read boundary", async () => {
  const store = memoryChatStore();
  const read = store.readTool;
  let calls = 0;
  store.readTool = (callback) => {
    calls += 1;
    return read(callback);
  };
  for (const toolStep of [toolCallStep, revenueCallStep]) {
    const model = scriptedChatModel([toolStep(SEMESTER, USAGE), textStep("Certo.", USAGE)]);
    const response = await memoryResponder({ createModel: () => model }, store)(
      systemAdminContext(),
      chatRequest({ question: QUESTION }),
    );
    await readUiChunks(response);
  }
  assert.equal(calls, 2);
});
