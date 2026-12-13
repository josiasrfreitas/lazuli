import assert from "node:assert/strict";
import { it } from "node:test";

import type { Context, StaffUser } from "@lazuli/api";

import { chatAccessFor, NO_CHAT_ACCESS, type ChatAccess } from "../../src/chat/access.js";
import { CHAT_TOOL_DATA_CLASS, restrictedRead, revenueModelOutput } from "../../src/chat/tools.js";
import { createChatResponder } from "../../src/chat/transport.js";

import {
  chatRequest,
  readUiChunks,
  scriptedChatModel,
  revenueCallStep,
  textStep,
  userMessage,
} from "../support/chat-test-support.js";
import { ADMIN_FIXTURE, contextFor } from "../support/support.js";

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
  // Any other identity keeps its own access: a simulated profile never grants a class.
  for (const role of ["ADMIN", "SECRETARY", "TEACHER", "FINANCE"] as const) {
    assert.equal(allowed(role), false);
    assert.equal(allowed(role, "dev"), false);
    assert.equal(allowed(role, "admin"), false);
  }
});

void it("refuses a non-SYSTEM_ADMIN identity that sends a simulated profile before a model exists", async () => {
  let modelsCreated = 0;
  const respond = createChatResponder({
    createModel: () => {
      modelsCreated += 1;
      return scriptedChatModel([textStep("Olá", USAGE)]);
    },
    allowSimulatedProfile: true,
  });
  const response = await respond(
    contextFor(ADMIN_FIXTURE),
    chatRequest({ messages: [userMessage(QUESTION)], viewAs: "dev" }),
  );
  assert.equal(response.status, 403);
  assert.equal(modelsCreated, 0);
});

void it("rejects a simulated profile that is not in the lab's list", async () => {
  const response = await createChatResponder({
    createModel: () => scriptedChatModel([textStep("Olá", USAGE)]),
    allowSimulatedProfile: true,
  })(systemAdminContext(), chatRequest({ messages: [userMessage(QUESTION)], viewAs: "owner" }));
  assert.equal(response.status, 400);
});

void it("sends the refusal to the interface as a result and only the bare fact to the model", async () => {
  const model = scriptedChatModel([
    revenueCallStep(SEMESTER, USAGE),
    textStep("Você não tem permissão para ver dados de faturamento.", USAGE),
  ]);
  const response = await createChatResponder({
    createModel: () => model,
    allowSimulatedProfile: true,
  })(
    systemAdminContext(),
    chatRequest({ messages: [userMessage(QUESTION)], viewAs: "restricted-admin" }),
  );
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
    const response = await createChatResponder({
      createModel: () => model,
      allowSimulatedProfile: dependencies.allowSimulatedProfile,
    })(
      systemAdminContext(),
      chatRequest({ messages: [userMessage(QUESTION)], viewAs: dependencies.viewAs }),
    );
    const chunks = await readUiChunks(response);
    const output = chunks.find((chunk) => chunk.type === "tool-output-available")?.output;
    assert.equal(output?.status, "ok");
    assert.equal(output?.months.length, 6);
  }
});
