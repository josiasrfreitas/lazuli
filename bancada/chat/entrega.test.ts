import test from "node:test";
import assert from "node:assert/strict";
import { deliver, checkRewrite, MissingReference } from "./entrega.js";
test("entrega resolve inclusive grupos, busca e marcação Markdown", () => {
  const labels = new Map([
    ["GRUPO_001", "Costa"],
    ["BUSCA_002", "José"],
    ["ALUNO_003", "João"],
  ]);
  assert.equal(
    deliver("**GRUPO_001** e BUSCA_002, aluno\\_003", (id) => labels.get(id)),
    "**Costa** e José, João",
  );
});
test("referência sem tradução nunca chega à tela", () => {
  for (const ref of [
    "GRUPO_900",
    "PESSOA_AMBIGUA_1",
    "REF_123",
    "OUTRO_111",
    "r12",
    "BUSCA_ALUNO_099",
  ]) {
    assert.throws(() => deliver(ref, () => undefined), /Referência/);
    assert.throws(() => deliver("GRUPO_001", () => ref), /Referência/);
  }
  assert.equal(
    deliver("R$ 5,00, E1 e 2026.2", () => undefined),
    "R$ 5,00, E1 e 2026.2",
  );
});

test("only registered school codes outside reserved namespaces may pass unchanged", () => {
  const codes = new Set(["INGLES_12", "EJA_2", "R12", "ALUNO_001", "REF_003"]);
  assert.equal(
    deliver("ingles_12 e EJA_2", () => undefined, codes),
    "ingles_12 e EJA_2",
  );
  assert.equal(
    deliver("TURMA_040", () => "INGLES_12", codes),
    "INGLES_12",
  );
  for (const ref of ["INGLES_13", "r12", "ALUNO_001", "REF_003"])
    assert.throws(() => deliver(ref, () => undefined, codes), /Referência/);
});

test("the error identifies only the model marker and never a private label", () => {
  assert.throws(() => deliver("r12", () => undefined), { reference: "r12" });
  assert.throws(() => deliver("TURMA_002", () => "REF_333"), { reference: undefined });
});

test("the rewrite cannot guess a different person", () => {
  checkRewrite("ALUNO_004", "BUSCA_ALUNO_004");
  assert.throws(() => checkRewrite("ALUNO_040", "ALUNO_004"), /Referência/);
});

test("the diagnostic distinguishes an existing id without a label from an unknown id", () => {
  const ids = new Map([["REF_001", "id"]]);
  assert.equal(new MissingReference("REF_001").shape(ids), "unlabelled-id");
  assert.equal(new MissingReference("REF_002").shape(ids), "unknown-reference");
  assert.equal(new MissingReference("SCHOOL_42").shape(ids), "word-number");
  assert.equal(new MissingReference().shape(ids), "private-label");
});
