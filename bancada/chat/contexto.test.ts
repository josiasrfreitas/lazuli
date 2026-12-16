import test from "node:test";
import assert from "node:assert/strict";
import { contexto } from "./contexto.js";
import type { Result, Turn } from "./contract.js";
const base: Result = {
  name: "lista_parcelas",
  columns: [],
  rows: [],
  total: 0,
  filters: { de: "2026-12-01" },
  cut: false,
};
test("o primeiro pedido segue intacto", () =>
  assert.equal(contexto("olá", [], new Map(), []), "olá"));
test("distingue conjunto vazio de contagem e herda a data", () => {
  const turns = [
    {
      calls: [
        { id: "r1", input: {} },
        { id: "r2", input: { sql: "select count(*) as n from r1 where situacao = 'OVERDUE'" } },
      ],
    },
  ] as Turn[];
  const text = contexto(
    "quanto?",
    [{ question: "vencidas", answer: "zero", ids: ["r1", "r2"] }],
    new Map([
      ["r1", base],
      [
        "r2",
        {
          ...base,
          filters: {},
          coverage: [{ id: "r1", name: base.name, filters: base.filters }],
          total: 1,
          rows: [{ n: 0 }],
        },
      ],
    ]),
    turns,
  );
  assert.match(text, /r1 .*0 linhas · conjunto vazio/);
  assert.match(
    text,
    /recorte atual r2 .*de 01\/12\/2026, situação vencida · 1 linha · contagem zero/,
  );
});
test("mantém os vínculos mesmo quando há muitas parcelas da família", () => {
  const rows = Array.from({ length: 14 }, () => ({ aluno: "ALUNO_359", pagador: "PAGADOR_137" }));
  const text = contexto(
    "quem?",
    [{ question: "família", answer: "PAGADOR_137", ids: ["r1"] }],
    new Map([["r1", { ...base, rows, total: 14 }]]),
    [],
  );
  assert.match(text, /14 linhas · ALUNO_359, PAGADOR_137/);
});
test("preserva o primeiro quadro e quatro resultados recentes, com escopo individual", () => {
  const archive = Array.from({ length: 7 }, (_, i) => ({
    question: "pedido",
    answer: i === 1 ? "| nome |\n|---|\n| ALUNO_001 |" : "texto",
    ids: ["r" + (i + 1)],
  }));
  const text = contexto(
    "volta",
    archive,
    new Map(archive.map((e) => [e.ids[0]!, { ...base, filters: { aluno: "ALUNO_001" } }])),
    [],
  );
  assert.match(text, /primeiro quadro · r2 /);
  assert.doesNotMatch(text, /\br[13]\b/);
  assert.match(text, /recorte atual r7 · só sobre ALUNO_001/);
});
