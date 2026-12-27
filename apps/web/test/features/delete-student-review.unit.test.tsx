import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DeletionReview } from "../../src/features/students/profile/delete-student-dialog";

const preview: Parameters<typeof DeletionReview>[0]["preview"] = {
  studentId: "00000000-0000-4000-8000-000000000001",
  studentName: "Aluno Exemplo",
  contracts: 1,
  openCharges: { count: 4, cents: 120_000 },
  payments: { count: 0, cents: 0 },
  payers: ["Pagador Exemplo"],
  classes: ["Turma Exemplo"],
  attendance: 2,
  placements: 0,
  appointments: 0,
  leads: 0,
  notes: 0,
  files: 1,
  version: "v",
};

void test("the review lists only what is affected and says the payer stays", () => {
  const html = renderToStaticMarkup(<DeletionReview preview={preview} />);
  assert.match(html, /Cobranças em aberto/);
  assert.match(html, /1\.200,00/);
  assert.match(html, /Turma Exemplo/);
  assert.match(html, /Pagador Exemplo continua cadastrado/);
  assert.doesNotMatch(html, /Anotações/);
});

void test("a payment blocks the deletion and leads to where it is reversed", () => {
  const html = renderToStaticMarkup(
    <DeletionReview preview={{ ...preview, payments: { count: 1, cents: 30_000 } }} />,
  );
  assert.match(html, /tem pagamento registrado/);
  assert.match(html, /Cancelar \/ estornar recebimento/);
  assert.match(html, /secao=financeiro/);
  assert.doesNotMatch(html, /O que sai das telas/);
});

void test("a student who pays for themself is not described as someone else", () => {
  const html = renderToStaticMarkup(
    <DeletionReview preview={{ ...preview, payers: ["Aluno Exemplo"] }} />,
  );
  assert.match(html, /Aluno Exemplo continua cadastrado como pagador/);
  assert.doesNotMatch(html, /outros alunos/);
});
