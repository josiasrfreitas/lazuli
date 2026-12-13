import assert from "node:assert/strict";
import { it } from "node:test";

import { createCaller, type Context, type StaffUser } from "@lazuli/api";

import { createChatResponder } from "../../src/chat/transport.js";

import {
  chatRequest,
  readUiChunks,
  scriptedChatModel,
  textStep,
  toolCallStep,
  userMessage,
} from "../support/chat-test-support.js";
import { ADMIN_FIXTURE, contextFor, TEACHER_FIXTURE } from "../support/support.js";

const SYSTEM_ADMIN: StaffUser = {
  id: "00000000-0000-0000-0000-0000000005ad",
  name: "Administradora do Sistema de Teste",
  email: "system-admin@example.com",
  role: "SYSTEM_ADMIN",
  isEnabled: true,
};
const NOW = new Date("2026-12-13T15:00:00Z");
const QUESTION = "Quantas matrículas tivemos por mês no último semestre?";
const SEMESTER = { startMonth: "2026-07", endMonth: "2026-12" };
const USAGE = { input: 10, output: 5 };

/** Stands in for the database: these tests observe what reaches the model and the browser. */
function systemAdminContext(): Context {
  const db = { chatUsage: { create: () => Promise.resolve({}) } };
  return { db: db as object as Context["db"], staffUser: SYSTEM_ADMIN, now: NOW };
}

void it("refuses every identity that is not an active SYSTEM_ADMIN before a model exists", async () => {
  const cases: [StaffUser | null, number][] = [
    [null, 401],
    [ADMIN_FIXTURE, 403],
    [TEACHER_FIXTURE, 403],
  ];
  for (const [staffUser, status] of cases) {
    const model = scriptedChatModel([textStep("Olá", USAGE)]);
    let modelsCreated = 0;
    const respond = createChatResponder({
      createModel: () => {
        modelsCreated += 1;
        return model;
      },
    });
    const response = await respond(
      contextFor(staffUser),
      chatRequest({ messages: [userMessage(QUESTION)] }),
    );
    assert.equal(response.status, status, `status for ${staffUser?.role ?? "no session"}`);
    assert.equal(modelsCreated, 0, `model created for ${staffUser?.role ?? "no session"}`);
    assert.equal(model.doStreamCalls.length, 0);
  }
});

void it("keeps the usage query for SYSTEM_ADMIN only", async () => {
  await assert.rejects(createCaller(contextFor(null)).chat.usageByPersonDay(), {
    code: "UNAUTHORIZED",
  });
  await assert.rejects(createCaller(contextFor(ADMIN_FIXTURE)).chat.usageByPersonDay(), {
    code: "FORBIDDEN",
  });
});

void it("keeps the usage totals and the model price list for SYSTEM_ADMIN only", async () => {
  for (const [staffUser, code] of [
    [null, "UNAUTHORIZED"],
    [ADMIN_FIXTURE, "FORBIDDEN"],
    [TEACHER_FIXTURE, "FORBIDDEN"],
  ] as const) {
    const caller = createCaller(contextFor(staffUser));
    await assert.rejects(caller.chat.usageByPerson(), { code });
    await assert.rejects(caller.chat.models(), { code });
  }
});

void it("reports that the chat is not configured when there is no provider key", async () => {
  const response = await createChatResponder({ createModel: () => null })(
    systemAdminContext(),
    chatRequest({ messages: [userMessage(QUESTION)] }),
  );
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    code: "CHAT_NOT_CONFIGURED",
    message: "O chat ainda não está configurado neste ambiente.",
  });
});

void it("sends the full tool result to the interface and only the aggregate to the model", async () => {
  const model = scriptedChatModel([
    toolCallStep(SEMESTER, USAGE),
    textStep("Foram matrículas fictícias.", USAGE),
  ]);
  const response = await createChatResponder({ createModel: () => model })(
    systemAdminContext(),
    chatRequest({ messages: [userMessage(QUESTION)] }),
  );
  const chunks = await readUiChunks(response);

  const toolOutput = chunks.find((chunk) => chunk.type === "tool-output-available");
  assert.ok(toolOutput, "the interface receives the tool output");
  const output = toolOutput.output;
  assert.ok(output, "the tool output has a payload");
  assert.deepEqual(
    output.months.map(({ month }) => month),
    ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"],
  );
  assert.ok(output.total > 0);
  assert.equal(output.rows.length, output.total);
  assert.match(output.rows[0]!.studentName, / de Teste \d+$/u);

  assert.equal(model.doStreamCalls.length, 2);
  const followUp = model.doStreamCalls[1]!.prompt;
  const toolMessage = followUp.find((message) => message.role === "tool");
  assert.ok(toolMessage, "the follow-up request carries the tool result");
  const [result] = toolMessage.content;
  assert.equal(result?.type, "tool-result");
  assert.deepEqual(result.output, {
    type: "json",
    value: {
      fictitious: true,
      startMonth: "2026-07",
      endMonth: "2026-12",
      months: output.months,
      total: output.total,
    },
  });
  assert.doesNotMatch(JSON.stringify(followUp), /de Teste|rows|studentName/u);
});

void it("keeps rows away from the model when the client sends a past tool result back", async () => {
  const model = scriptedChatModel([textStep("Agosto foi o maior mês.", USAGE)]);
  const pastAnswer = {
    id: "assistant-1",
    role: "assistant",
    parts: [
      {
        type: "tool-enrollmentsByMonth",
        toolCallId: "call-1",
        state: "output-available",
        input: { startMonth: "2026-08", endMonth: "2026-08" },
        output: {
          fictitious: true,
          startMonth: "2026-08",
          endMonth: "2026-08",
          months: [{ month: "2026-08", enrollments: 2 }],
          total: 2,
          rows: [
            {
              id: "r1",
              studentName: "Fulano de Teste 20260801",
              className: "Turma Fictícia A",
              enrolledOn: "2026-08-03",
            },
            {
              id: "r2",
              studentName: "Beltrana de Teste 20260802",
              className: "Turma Fictícia B",
              enrolledOn: "2026-08-09",
            },
          ],
        },
      },
      { type: "text", text: "Foram 2 matrículas fictícias." },
    ],
  };
  const response = await createChatResponder({ createModel: () => model })(
    systemAdminContext(),
    chatRequest({
      messages: [
        userMessage(QUESTION),
        pastAnswer,
        userMessage("E qual foi o maior mês?", "user-2"),
      ],
    }),
  );
  await readUiChunks(response);

  assert.equal(model.doStreamCalls.length, 1);
  const prompt = JSON.stringify(model.doStreamCalls[0]!.prompt);
  assert.match(prompt, /"enrollments":2/u);
  assert.doesNotMatch(prompt, /de Teste|rows|studentName|Turma Fictícia/u);
});

void it("streams a tool failure to the interface as an error state and still answers", async () => {
  const model = scriptedChatModel([
    toolCallStep(SEMESTER, USAGE),
    textStep("Não consegui consultar as matrículas.", USAGE),
  ]);
  const response = await createChatResponder({ createModel: () => model })(
    systemAdminContext(),
    chatRequest({ messages: [userMessage(QUESTION)], simulateToolFailure: true }),
  );
  const chunks = await readUiChunks(response);

  const failure = chunks.find((chunk) => chunk.type === "tool-output-error");
  assert.ok(failure, "the interface receives the tool error");
  // The interface gets the generic message, never the tool's internal error text.
  assert.equal(failure.errorText, "Não foi possível gerar a resposta. Tente novamente.");
  assert.equal(
    chunks.some((chunk) => chunk.type === "tool-output-available"),
    false,
  );
  assert.equal(
    chunks
      .filter((chunk) => chunk.type === "text-delta")
      .map((chunk) => chunk.delta)
      .join(""),
    "Não consegui consultar as matrículas.",
  );
});
