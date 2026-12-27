import assert from "node:assert/strict";
import { test } from "node:test";
import { saveStudentLedgerInputSchema } from "../src/index.js";

const ID = "7496daba-371d-4eec-b980-138d314ed34d";
const OTHER = "7e6f33af-cb96-4c78-8917-bced0ea724f9";
const newPayer = {
  name: "Tia de teste",
  documentType: "CPF",
  documentNumber: "52998224725",
  phone: "82999990000",
};
const messages = (extra: object): string[] => {
  const { error } = saveStudentLedgerInputSchema.safeParse({
    studentId: ID,
    commandId: ID,
    version: "v1",
    text: "Livro lançado",
    enrollments: { put: [], remove: [] },
    charges: { put: [], remove: [] },
    ...extra,
  });
  return (error?.issues ?? []).map(({ message }) => message);
};
const book = (extra: object): object => ({ books: [{ stageId: ID, chargeIds: [], ...extra }] });

void test("only a book without charges says why it is free, and it has to", () => {
  const refusal = ["Só o livro sem cobrança leva motivo, e precisa dele."];
  assert.deepEqual(messages(book({ chargeIds: [OTHER] })), []);
  assert.deepEqual(messages(book({ scholarshipAgreement: "Sorteio da escola" })), []);
  assert.deepEqual(messages(book({})), refusal);
  assert.deepEqual(
    messages(book({ chargeIds: [OTHER], scholarshipAgreement: "Sorteio da escola" })),
    refusal,
  );
});

void test("the payer is one on record or a new one", () => {
  assert.deepEqual(messages({ payerId: ID }), []);
  assert.deepEqual(messages({ newPayer }), []);
  assert.deepEqual(messages({ payerId: ID, newPayer }), [
    "Escolha um pagador já cadastrado ou cadastre outro, não os dois.",
  ]);
});
