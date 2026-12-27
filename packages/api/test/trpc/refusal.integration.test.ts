import assert from "node:assert/strict";
import { before, test } from "node:test";
import { ADMIN, callHttpMutation, ensureAdminUser } from "../support/finance-test-support.js";

type Refusal = {
  message: string;
  data: { zodError: { fieldErrors: Record<string, string[]> } | null };
};
async function refusalOf(path: string, body: object): Promise<Refusal> {
  const response = await callHttpMutation({ path, staffUser: ADMIN, body });
  const { error } = (await response.json()) as { error: { json: Refusal } };
  return error.json;
}
const lead = { fullName: "Pessoa de teste", phone: "79900000001", email: "sem-arroba" };

void before(() => ensureAdminUser());

void test("a refused e-mail is named, alone or with another field", async () => {
  const alone = await refusalOf("admissions.capture", { lead });
  assert.match(alone.message, /E-mail inválido\./);
  assert.ok(alone.data.zodError?.fieldErrors["lead"]?.includes("E-mail inválido."));
  const both = await refusalOf("admissions.capture", { lead: { ...lead, fullName: "" } });
  assert.match(both.message, /E-mail inválido\./);
  assert.match(both.message, /nome/i);
});

void test("what the screens show of a refusal is never in English", async () => {
  const deleted = await refusalOf("students.delete", {
    id: "?",
    reason: "Cadastro repetido",
    version: "a".repeat(64),
  });
  assert.equal(deleted.message, "Cadastro inválido.");
  const created = await refusalOf("students.create", { fullName: 3, status: "?" });
  assert.deepEqual(created.data.zodError?.fieldErrors, {
    fullName: ["Nome inválido."],
    status: ["Situação inválida."],
  });
  assert.equal(created.message, "Nome inválido. Situação inválida.");
});
