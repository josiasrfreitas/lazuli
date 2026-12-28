import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelMessage } from "ai";
import { context, lighten, type Exchange } from "../../src/assistant/history.js";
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
  assert.match(message, /recorte atual r6.*01\/01\/2026.*turno noite.*parcial/u);
});

void it("drops past reasoning only when the conversation has grown", () => {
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
  const short = talk(10);
  assert.equal(lighten(short), short);
  assert.deepEqual(lighten(talk(40_000)), [
    { role: "user", content: "Quantos alunos?" },
    { role: "assistant", content: [{ type: "text", text: "Dez." }] },
  ]);
});
