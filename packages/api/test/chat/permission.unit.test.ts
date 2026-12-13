import assert from "node:assert/strict";
import { it } from "node:test";

import type { Context, StaffUser } from "@lazuli/api";

import { chatAccessFor, NO_CHAT_ACCESS, type ChatAccess } from "../../src/chat/access.js";
import { MAX_HISTORY_TURNS } from "../../src/chat/history.js";
import { CHAT_TOOL_DATA_CLASS, restrictedRead, revenueModelOutput } from "../../src/chat/tools.js";

import {
  chatRequest,
  memoryChatStore,
  memoryResponder,
  readUiChunks,
  scriptedChatModel,
  revenueCallStep,
  textStep,
  userMessage,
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

void it("keeps the own access of a non-SYSTEM_ADMIN that sends a simulated profile", async () => {
  // A teacher allowed individually asks as "Dev": the profile is ignored, so revenue stays refused.
  const store = memoryChatStore({ allowedUserIds: [TEACHER_FIXTURE.id] });
  const model = scriptedChatModel([
    revenueCallStep(SEMESTER, USAGE),
    textStep("Você não tem permissão para ver esse dado.", USAGE),
  ]);
  const response = await memoryResponder(
    { createModel: () => model, allowSimulatedProfile: true },
    store,
  )(contextFor(TEACHER_FIXTURE), chatRequest({ messages: [userMessage(QUESTION)], viewAs: "dev" }));
  const chunks = await readUiChunks(response);

  const toolOutput = chunks.find((chunk) => chunk.type === "tool-output-available");
  assert.deepEqual(toolOutput?.output, { status: "denied", dataClass: "revenue-totals" });
  assert.equal(store.turns[0]?.simulatedProfile, null);
});

void it("rejects a simulated profile that is not in the lab's list", async () => {
  const response = await memoryResponder({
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
  const response = await memoryResponder({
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
    const response = await memoryResponder({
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

/** An earlier answer, as the browser sends it back: the revenue obtained under a broader profile. */
const PAST_REVENUE_ANSWER = {
  id: "assistant-1",
  role: "assistant",
  parts: [
    {
      type: "tool-revenueByMonth",
      toolCallId: "call-1",
      state: "output-available",
      input: { startMonth: "2026-08", endMonth: "2026-08" },
      output: {
        status: "ok",
        fictitious: true,
        startMonth: "2026-08",
        endMonth: "2026-08",
        months: [{ month: "2026-08", expectedCents: 19_876_543, receivedCents: 17_654_321 }],
        expectedCents: 19_876_543,
        receivedCents: 17_654_321,
      },
    },
    { type: "text", text: "Em agosto recebemos R$ 176.543,21 de R$ 198.765,43 previstos." },
  ],
};

async function promptAfterPastRevenue(viewAs: string): Promise<string> {
  const model = scriptedChatModel([textStep("Certo.", USAGE)]);
  const response = await memoryResponder({
    createModel: () => model,
    allowSimulatedProfile: true,
  })(
    systemAdminContext(),
    chatRequest({
      messages: [
        userMessage(QUESTION),
        PAST_REVENUE_ANSWER,
        userMessage("E qual foi o percentual recebido?", "user-2"),
      ],
      viewAs,
    }),
  );
  await readUiChunks(response);
  return JSON.stringify(model.doStreamCalls[0]!.prompt);
}

void it("does not pass a past revenue result to the model under a profile that may not see it", async () => {
  const narrower = await promptAfterPastRevenue("restricted-admin");
  assert.match(narrower, /"status":"denied","reason":"missing-permission"/u);
  assert.doesNotMatch(narrower, /Cents|19876543|17654321|176\.543|198\.765/u);

  // The same history under a profile with the capability still reaches the model as data.
  const allowedProfile = await promptAfterPastRevenue("admin");
  assert.match(allowedProfile, /"receivedCents":17654321/u);
});

void it("sends the model only the latest turns of a long session", async () => {
  const turns = MAX_HISTORY_TURNS + 3;
  const messages = Array.from({ length: turns }, (_unused, index) => [
    userMessage(`Pergunta número ${index + 1}`, `user-${index + 1}`),
    { id: `assistant-${index + 1}`, role: "assistant", parts: [{ type: "text", text: "Certo." }] },
  ])
    .flat()
    .slice(0, -1);
  const model = scriptedChatModel([textStep("Certo.", USAGE)]);
  const response = await memoryResponder({ createModel: () => model })(
    systemAdminContext(),
    chatRequest({ messages }),
  );
  await readUiChunks(response);

  const asked = model.doStreamCalls[0]!.prompt.filter((message) => message.role === "user");
  assert.equal(asked.length, MAX_HISTORY_TURNS);
  const prompt = JSON.stringify(asked);
  assert.doesNotMatch(prompt, /Pergunta número 3"/u);
  assert.match(prompt, /Pergunta número 4"/u);
  assert.ok(prompt.includes(`Pergunta número ${turns}"`));
});
