import assert from "node:assert/strict";
import { it } from "node:test";
import { Aliases } from "../../src/assistant/aliases.js";

const aliases = new Aliases(
  new Map(),
  new Map([
    [
      "first",
      { name: "Exemplo Sintético", kind: "ALUNO", documents: ["12345678909", "AB.345 67"] },
    ],
    ["second", { name: "Pessoa Fictícia", kind: "ALUNO", documents: ["321.654.987-00"] }],
  ]),
);
void it("matches document formatting in either direction without consuming adjacent business values", () => {
  assert.equal(aliases.mask("123.456.789-09 2026-01-02"), "ALUNO_001 2026-01-02");
  assert.equal(aliases.mask("123 456 789 09 em 15/12/2026"), "ALUNO_001 em 15/12/2026");
  assert.equal(aliases.mask("AB34567"), "ALUNO_001");
  assert.equal(aliases.mask("32165498700"), "ALUNO_002");
});
void it("redacts unknown contacts and preserves dates, currency and result references", () => {
  const values = "15/12/2026 R$ 12.345,67 r18";
  for (const item of [
    "987.654.321-10",
    "98765432110",
    "(11) 98765-4321",
    "fixture@example.invalid",
  ]) {
    assert.equal(aliases.mask(item + " " + values), "[contato não localizado] " + values);
  }
});
