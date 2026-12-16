import test from "node:test";
import assert from "node:assert/strict";
import { deliver } from "./entrega.js";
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
