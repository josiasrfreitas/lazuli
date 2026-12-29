import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeResponse } from "../../src/assistant/recover.js";
import type { Decoded, PieceNote } from "../../src/assistant/parts.js";
import type { Result, Row } from "../../src/assistant/result.js";
import { SourceError } from "../../src/assistant/sources/contract.js";

/* A chart that cannot be drawn as asked still shows its data, and says why in plain words. */

const MONTHS = 14;
const months = Array.from({ length: MONTHS }, (_item, index) => {
  const month = String((index % 12) + 1).padStart(2, "0");
  return String(2025 + Math.floor(index / 12)) + "-" + month;
});
/** Invented teachers, the larger the number the more they received; the last one has no name. */
function byTeacher(teachers: number, additive: string[]): Result {
  const rows: Row[] = Array.from({ length: teachers }, (_item, index) => index).flatMap((index) =>
    months.map((mes) => ({
      mes,
      professor: index === teachers - 1 ? null : "Professor Exemplo " + String(index + 1),
      valor: index + 1,
    })),
  );
  return {
    name: "calcular",
    rows,
    total: rows.length,
    additive,
    columns: [
      { name: "mes", type: "text" },
      { name: "professor", type: "text" },
      { name: "valor", type: "number" },
    ],
    filters: {},
    cut: false,
  };
}
const line = {
  type: "chart",
  result: "r1",
  title: "Receita por mês e professor",
  ["x"]: "mes",
  ["y"]: "valor",
  form: "line",
  extra: [],
  split: "professor",
  width: "full",
  style: null,
};
const intro = { type: "text", text: "Veja mês a mês." };
type Told = Parameters<PieceNote>[0];
function respond(parts: object[], source: Result & { told?: Told[] }): Promise<Decoded> {
  const conversation = {
    result: (id: string) =>
      id === "r1" ? Promise.resolve(source) : Promise.reject(new SourceError("Unavailable")),
    deliver: (text: string) => Promise.resolve({ text, unknown: [] }),
  };
  return decodeResponse(JSON.stringify({ parts }), {
    conversation,
    results: new Map(),
    tell: (piece) => source.told?.push(piece),
  });
}

for (const form of ["line", "area", "bar", "stacked"]) {
  void test(
    "draws twelve teachers over fourteen months in " + form + " without asking again",
    async () => {
      const decoded = await respond([intro, { ...line, form }], byTeacher(12, ["valor"]));
      assert.deepEqual(decoded.problems, []);
      assert.deepEqual(decoded.answer[1], {
        ...line,
        form,
        foldedSeries: { shown: 7, total: 12 },
        measureTotals: { valor: 78 * MONTHS },
      });
      assert.equal(decoded.notes.length, 1);
      assert.match(decoded.notes[0]!, /12 séries mostra as 7 maiores.*Outros/u);
      assert.doesNotMatch(decoded.masked, /foldedSeries/u);
    },
  );
}

void test("shows twelve averages as a heat map, and says why", async () => {
  const decoded = await respond([intro, line], byTeacher(12, []));
  assert.deepEqual(decoded.problems, []);
  assert.deepEqual(decoded.answer[1], { ...line, form: "heatmap" });
  assert.deepEqual(decoded.answer[2], {
    type: "text",
    text: "São 12 séries, e esses valores não se somam, como médias e percentuais. Mostro em mapa de calor.",
  });
  assert.match(decoded.notes[0]!, /gráfico de linha, porque.*mapa de calor/u);
});

void test("shows what not even a heat map holds as a table", async () => {
  const decoded = await respond([intro, line], byTeacher(30, []));
  assert.deepEqual(decoded.problems, []);
  const [, piece, note] = decoded.answer;
  assert.deepEqual(piece?.type === "table" && piece.columns, ["mes", "valor", "professor"]);
  assert.match(JSON.stringify(note), /séries demais/u);
});

void test("puts a table with a plain reason where a chart beside text was refused", async () => {
  const ring = { ...line, form: "ring", split: null };
  const decoded = await respond([intro, ring], byTeacher(2, ["valor"]));
  assert.deepEqual(
    decoded.answer.map((piece) => piece?.type),
    ["text", "table", "text"],
  );
  const words = JSON.stringify(decoded.answer[2]) + decoded.notes.join(" ");
  assert.match(words, /Mostro em tabela porque esse formato só serve para 2 a 8 categorias/u);
  assert.doesNotMatch(words, /\br1\b|split|extra|Agrupe/u);
});

void test("keeps the numbers when only their comparison was refused", async () => {
  const one = {
    ...byTeacher(1, ["valor"]),
    rows: [{ mes: "2026-01", professor: "A", valor: 5 }],
    total: 1,
  };
  const item = { result: "r1", column: "valor", label: "Agora" };
  const piece = { type: "numbers", width: "full", items: [{ ...item, compare: item }] };
  const decoded = await respond([piece], one);
  const numbers = decoded.answer.find((part) => part?.type === "numbers");
  assert.equal(numbers?.type === "numbers" && numbers.items[0]?.compare, null);
  assert.match(JSON.stringify(decoded.answer), /sem a comparação porque/u);
});

void test("leaves a gap only where there is no data to show", async () => {
  const decoded = await respond([intro, { ...line, result: "r9" }], byTeacher(2, ["valor"]));
  assert.equal(decoded.answer[1], null);
  assert.match(decoded.notes[0]!, /não estão neste resultado/u);
});

void test("keeps the new pieces in the log as they were asked, with a code for each change", async () => {
  const number = { result: "r1", column: "valor", label: "Agora", compare: null };
  const numbers = { type: "numbers", width: "full", items: [number] };
  const told: Told[] = [];
  const ring = { ...line, form: "ring", split: null };
  await respond([intro, line, ring, numbers], { ...byTeacher(12, ["valor"]), told });
  await respond([intro, line], { ...byTeacher(12, []), told });
  assert.deepEqual(told, [
    { type: "text", outcome: "accepted" },
    { type: "chart", form: "line", outcome: "adapted", code: "chart_many_series" },
    { type: "chart", form: "ring", outcome: "refused", code: "chart_slices" },
    { type: "numbers", outcome: "refused", code: "piece_numbers" },
    { type: "text", outcome: "accepted" },
    { type: "chart", form: "line", outcome: "adapted", code: "chart_many_series" },
  ]);
});

void test("remembers one line for each piece, however much was changed in it", async () => {
  const style = {
    sort: "as-given",
    top: 3,
    labels: "none",
    legend: "auto",
    highlight: ["Ninguém"],
    reference: null,
    palette: "categorical",
    subtitle: null,
  };
  for (const additive of [["valor"], []]) {
    const told: Told[] = [];
    const source = { ...byTeacher(12, additive), told };
    const decoded = await respond([intro, { ...line, style }, line], source);
    assert.equal(decoded.notes.length, 2, decoded.notes.join("\n"));
    assert.equal(told.length, 3);
  }
});
