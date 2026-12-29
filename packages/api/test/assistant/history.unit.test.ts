import { Aliases, createAliasBook } from "../../src/assistant/aliases.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelMessage } from "ai";
import { context, lighten, settledPeople, type Exchange } from "../../src/assistant/history.js";
import type { Result } from "../../src/assistant/result.js";

void it("keeps intermediate filters and limit warnings after a series of aggregates", () => {
  const entry: Exchange = {
    ids: ["r1", "r2", "r3", "r4", "r5", "r6"],
    question: "Quantos?",
    answer: "",
    table: undefined,
    calls: new Map(),
  };
  entry.calls.set("r1", { nome: "lista_aulas" });
  entry.calls.set("r2", {
    ids: ["r1"],
    steps: JSON.stringify([{ op: "filter", column: "turno", test: "eq", value: "noite" }]),
  });
  for (const id of [3, 4, 5, 6]) entry.calls.set("r" + String(id), { ids: ["r" + String(id - 1)] });
  const result: Result = {
    name: "calcular",
    total: 1,
    columns: [],
    rows: [{ total: 1 }],
    filters: {},
    cut: false,
    limited: true,
    coverage: [{ id: "r1", name: "lista_aulas", filters: { de: "2026-01-01" } }],
  };
  const message = context("E agora?", { archive: [entry], results: new Map([["r6", result]]) });
  assert.match(message, /último resultado r6.*01\/01\/2026.*turno noite.*parcial/u);
});

const talk = (size: number): ModelMessage[] => [
  { role: "user", content: "Quantos alunos?" },
  {
    role: "assistant",
    content: [
      { type: "reasoning", text: "x".repeat(size) },
      { type: "text", text: "Dez." },
    ],
  },
];

void it("drops past reasoning only when the conversation has grown", () => {
  const short = talk(10);
  assert.equal(lighten(short), short);
  assert.deepEqual(lighten(talk(40_000)), [
    { role: "user", content: "Quantos alunos?" },
    { role: "assistant", content: [{ type: "text", text: "Dez." }] },
  ]);
});

function exchange(question: string, answer = ""): Exchange {
  return { question, answer, ids: [], calls: new Map(), table: undefined };
}

void it("resolves only a first name settled in a prior question, excluding option lists and answers", () => {
  const people = new Aliases(
    createAliasBook(),
    new Map([
      ["one", { name: "Helena Ribeiro", kind: "ALUNO" }],
      ["two", { name: "Helena Martins", kind: "ALUNO" }],
      ["three", { name: "Pedro Ribeiro", kind: "ALUNO" }],
    ]),
  );
  const question = people.mask("A Helena veio?");
  const archive = [exchange(question, people.token("one")), exchange("E ontem?")];
  const again = (word: string): string => people.mask(word, { settled: settledPeople(archive) });
  assert.match(again("Helena"), /PESSOA_AMBIGUA_/u);
  archive.push(exchange(people.mask("Helena Martins")), exchange("Quantas aulas?"));
  assert.equal(again("volte na da helena"), "volte na da " + people.token("two"));
  archive.push(exchange(people.mask("Helena Ribeiro")));
  assert.match(again("Helena"), /PESSOA_AMBIGUA_/u);
  assert.match(again("Ribeiro"), /PESSOA_AMBIGUA_/u);
});

void it("describes a prior person filter without making it the default for a general question", () => {
  const result: Result = {
    name: "lista_parcelas",
    total: 0,
    columns: [],
    rows: [],
    filters: { pagador: "PAGADOR_005", de: "2026-01-01" },
    cut: false,
  };
  const state = {
    archive: [{ ...exchange("E esse pagador?"), ids: ["r1"] }],
    results: new Map([["r1", result]]),
  };
  const general = context("Quanto a escola recebeu no total?", state);
  assert.doesNotMatch(general, /recorte atual|só sobre/u);
  assert.match(general, /último resultado r1.*PAGADOR_005.*01\/01\/2026.*perguntas gerais/u);
  assert.match(context("E dele?", state), /pagador PAGADOR_005/u);
  result.filters = { de: "2026-01-01" };
  assert.doesNotMatch(context("E o mês seguinte?", state), /filtro pessoal/u);
});
