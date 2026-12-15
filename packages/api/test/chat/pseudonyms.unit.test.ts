import assert from "node:assert/strict";
import { test } from "node:test";
import { Pseudonyms, type DirectoryEntry, type Table } from "../../src/chat/pseudonyms.js";
const options = { today: "2026-12-15", shareTraffic: false };
const person: DirectoryEntry = { kind: "ALUNO", id: "fixture-id", name: "Rósa de Exemplo" };
const table: Table = {
  name: "turmas",
  columns: [
    { name: "nome", type: "text", person: "ALUNO", idColumn: "id" },
    { name: "id", type: "text", kind: "private" },
    { name: "texto", type: "text" },
    { name: "idade", type: "date", kind: "birthDate" },
    { name: "telefone", type: "text", kind: "presence" },
    { name: "codigo", type: "text", kind: "class", idColumn: "turma" },
    { name: "turma", type: "text", kind: "reference", reference: "turma" },
    { name: "total", type: "number" },
  ],
  rows: [
    {
      nome: person.name,
      id: person.id,
      texto: "observação",
      idade: "2010-12-16",
      telefone: "00000000",
      codigo: "DOCENTE-01",
      turma: "fixture-class",
      total: 4,
      extra: "oculto",
    },
  ],
};
test("projeta colunas declaradas, une tabelas e restaura só identidades", () => {
  const vault = new Pseudonyms(options);
  const masked = vault.maskPayload(table);
  const row = masked.rows[0]!;
  assert.match(String(row.nome), /^ALUNO_01_[a-f0-9]{6}$/u);
  assert.deepEqual(row, {
    nome: row.nome,
    idade: 15,
    telefone: "sim",
    codigo: row.turma,
    turma: row.turma,
    total: 4,
  });
  assert.match(String(row.turma), /^TURMA_01_/u);
  assert.doesNotMatch(JSON.stringify(vault.snapshot()), /Rósa|DOCENTE/u);
  const resumed = new Pseudonyms({ ...options, vault: vault.snapshot() });
  assert.deepEqual(resumed.maskPayload(table), masked);
  assert.notEqual(new Pseudonyms(options).maskPayload(table).rows[0]!.nome, row.nome);
  assert.deepEqual(new Pseudonyms({ ...options, shareTraffic: true }).maskPayload(table).rows, []);
});
test("nomes, ambiguidade e referências injetadas na pergunta", () => {
  const vault = new Pseudonyms(options);
  const entries = [person, { ...person, id: "second", name: "Rosa Teste" }];
  assert.deepEqual(vault.maskText("rosa", entries).choices, entries);
  assert.equal(vault.maskText("rosa", []).text, "rosa");
  const token = vault.maskPayload(table).rows[0]!.nome;
  assert.equal(
    vault.maskText("ROSA EXEMPLO e rósa de exemplo " + String(token), entries).text,
    String(token) + " e " + String(token) + " [oculto]",
  );
  assert.doesNotMatch(
    vault.maskText("Rosa 000.000.000-00 teste@example.invalid rua Teste, 7", [person]).text!,
    /Rosa|000|example|Teste/u,
  );
});
test("restaura em qualquer corte, descarta frase desconhecida ou sem acesso", async () => {
  const vault = new Pseudonyms(options);
  const token = String(vault.maskPayload(table).rows[0]!.nome);
  const text = "De " + token + "'s. " + token + "s! Outro ALUNO_99. Fim.";
  for (let i = 0; i < text.length; i++) {
    const parts = vault.unmaskStream([text.slice(0, i), text.slice(i)], async () => person.name);
    assert.equal(
      (await collect(parts)).join(""),
      "De " + person.name + "'s. " + person.name + "! Fim.",
    );
  }
  assert.deepEqual(await collect(vault.unmaskStream([text], async () => null)), [" Fim."]);
});

async function collect(stream: AsyncIterable<string>): Promise<string[]> {
  const chunks: string[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}
