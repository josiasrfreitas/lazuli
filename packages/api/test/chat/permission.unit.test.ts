import assert from "node:assert/strict";
import { it } from "node:test";

import type { Context, StaffUser } from "@lazuli/api";

import { chatAccessFor } from "../../src/chat/access.js";
import { chatCatalog } from "../../src/catalog/client.js";
import { createAnswer } from "../../src/catalog/model/answer.js";
import { createChatTools, chatInstructions } from "../../src/chat/tools.js";
import { hasCapability } from "@lazuli/auth/capabilities";
import {
  chatRequest,
  memoryChatStore,
  memoryResponder,
  readUiChunks,
  scriptedChatModel,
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

/** Stands in for the database: these tests observe what reaches the model and the browser. */
function systemAdminContext(): Context {
  const db = { chatUsage: { create: () => Promise.resolve({}) } };
  return { db: db as object as Context["db"], staffUser: SYSTEM_ADMIN, now: NOW };
}

function allowed(role: StaffUser["role"], viewAs?: Parameters<typeof chatAccessFor>[1]): boolean {
  return hasCapability(chatAccessFor({ ...SYSTEM_ADMIN, role }, viewAs).role, "revenue-totals");
}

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
    toolCallStep(SEMESTER, USAGE),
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
    toolCallStep(SEMESTER, USAGE),
    textStep("Você não tem permissão para ver dados de faturamento.", USAGE),
  ]);
  const response = await memoryResponder({
    createModel: () => model,
    allowSimulatedProfile: true,
  })(systemAdminContext(), chatRequest({ question: QUESTION, viewAs: "restricted-admin" }));
  const chunks = await readUiChunks(response);

  assert.ok(chunks.some((chunk) => chunk.data?.result?.status === "denied"));
  assert.doesNotMatch(JSON.stringify(model.doStreamCalls[0]), /receita_mensal/u);
  assert.doesNotMatch(
    JSON.stringify(model.doStreamCalls[1]?.prompt.at(-1)),
    /revenue-totals|rows/u,
  );
});

void it("registers exactly the model tools reviewed as read-only", () => {
  const client = chatCatalog({ staffUser: SYSTEM_ADMIN }, memoryChatStore().readTool);
  const options = {
    writer: { write: () => {} },
    answer: createAnswer(client),
    simulate: false,
    ids: [],
    calls: [],
  };
  const reviewed = { consultar: "read-only" } satisfies Record<
    keyof NonNullable<ReturnType<typeof createChatTools>>,
    "read-only"
  >;
  assert.deepEqual(Object.keys(createChatTools(client, options) ?? {}), Object.keys(reviewed));
});
void it("omits the tool for an empty listing and explains the lack of access", () => {
  const empty = chatCatalog({ staffUser: TEACHER_FIXTURE }, memoryChatStore().readTool);
  const options = {
    writer: { write: () => {} },
    answer: createAnswer(empty),
    simulate: false,
    ids: [],
    calls: [],
  };

  assert.equal(createChatTools(empty, options), undefined);
  assert.match(chatInstructions("2026-12-14", empty), /Sem acesso a dados/u);
});

function instructions(staffUser: StaffUser): string {
  return chatInstructions("2026-12-14", chatCatalog({ staffUser }, memoryChatStore().readTool));
}

function assertGap(staff: StaffUser): void {
  const prompt = instructions(staff);
  assert.ok(
    prompt.includes('um único bloco text contendo exatamente "Ainda não tenho esse recorte."'),
    staff.role,
  );
  assert.doesNotMatch(prompt, /Sem acesso aos dados financeiros|pelo título/u);
}

function assertRefusal(staff: StaffUser): void {
  const prompt = instructions(staff);
  assert.ok(
    prompt.includes('um único bloco text contendo exatamente "Sem acesso aos dados financeiros."'),
    staff.role,
  );
  assert.doesNotMatch(prompt, /Ainda não tenho esse recorte/u);
}

void it("calls a missing financial cut a gap, and only a lack of revenue access a refusal", () => {
  assertGap(SYSTEM_ADMIN);
  assertGap({ ...SYSTEM_ADMIN, role: "ADMIN" });
  assertRefusal(chatAccessFor(SYSTEM_ADMIN, "restricted-admin"));
  assertRefusal({ ...SYSTEM_ADMIN, role: "COORDINATOR" });
  assertRefusal({ ...SYSTEM_ADMIN, role: "SECRETARY" });
  const empty = instructions(TEACHER_FIXTURE);
  assert.match(empty, /Sem acesso a dados/u);
  assert.doesNotMatch(empty, /Ainda não tenho esse recorte|Sem acesso aos dados financeiros/u);
});
void it("never offers or runs pending reads for a chat administrator", async () => {
  const client = chatCatalog({ staffUser: SYSTEM_ADMIN }, memoryChatStore().readTool);
  assert.equal(
    client.list().items.some((item) => item.provenance.kind === "new-pending"),
    false,
  );
  const hidden = await client.run("despesas_mensais");
  assert.equal(hidden.status, "invalid");
});

void it("drops invalid blocks and charges at most one correction", async () => {
  const store = memoryChatStore();
  const invalid =
    '{"blocks":[{"type":"table","result":"private_call","columns":["private_column"]}]}';
  const model = scriptedChatModel([textStep(invalid, USAGE), textStep(invalid, USAGE)]);
  const response = await memoryResponder({ createModel: () => model }, store)(
    systemAdminContext(),
    chatRequest({ question: QUESTION }),
  );
  const body = await response.text();
  assert.match(body, /data-invalid/u);
  assert.doesNotMatch(body, /private_call|private_column|data-blocks/u);
  assert.equal(model.doStreamCalls.length, 2);
  assert.equal(store.records.at(-1)?.modelRequests, 2);
});
