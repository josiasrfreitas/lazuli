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
  return [...new Set((error?.issues ?? []).map(({ message }) => message))];
};
const book = (extra: object): object => ({
  books: [{ stageIds: [ID], chargeIds: [], seenPriceCents: null, ...extra }],
});

void test("only a book without charges says why it is free, and it has to", () => {
  const refusal = ["Livro de graça ou com bolsa precisa do motivo."];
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

void test("a refused field says what to do, in Portuguese", () => {
  const charge = {
    id: OTHER,
    kind: "OTHER",
    description: "Prova",
    enrollmentId: null,
    due: "2026-03-10",
    cents: 9000,
    own: {},
    credits: [],
    receipts: [],
    settled: null,
    extended: null,
    canceled: false,
    past: false,
  };
  const put = (change: object): string[] =>
    messages({ charges: { put: [{ ...charge, ...change }], remove: [] } });
  assert.deepEqual(put({}), []);
  assert.deepEqual(put({ cents: -1 }), ["O valor não pode ser negativo."]);
  assert.deepEqual(put({ cents: 1.5 }), ["Informe o valor em reais e centavos."]);
  assert.deepEqual(put({ cents: 2_147_483_648 }), ["O valor passa do limite de R$ 21.474.836,47."]);
  assert.deepEqual(put({ description: "a".repeat(121) }), ["Use até 120 caracteres na descrição."]);
  assert.deepEqual(put({ due: "31/02/2026" }), ["Data inválida."]);
});

void test("a partial scholarship has its reason, and a free book has no percentage", () => {
  const scholarshipAgreement = "Sorteio da escola";
  const charged = { chargeIds: [OTHER], scholarshipPct: 50 };
  assert.deepEqual(messages(book({ ...charged, scholarshipAgreement, priceCents: 9000 })), []);
  assert.deepEqual(messages(book(charged)), ["Livro de graça ou com bolsa precisa do motivo."]);
  assert.deepEqual(messages(book({ scholarshipPct: 50, scholarshipAgreement })), [
    "Livro sem cobrança já é bolsa de 100%.",
  ]);
  assert.deepEqual(messages(book({ chargeIds: [OTHER], priceCents: 9000 })), [
    "Sem bolsa, o preço é a soma das parcelas.",
  ]);
});
