import assert from "node:assert/strict";
import { test } from "node:test";
import { chartForms } from "../../src/assistant/answer.js";
import { decode, type Decoded } from "../../src/assistant/parts.js";
import type { Result, Row } from "../../src/assistant/result.js";
import { studentAge, ageBand } from "../../src/dashboard/home-audience.js";

const legacy = { type: "chart", result: "r1", title: "Alunos", ["x"]: "mes", ["y"]: "alunos" };
const chart = { ...legacy, width: "full", style: null, form: "bar", extra: [], split: null };
const rows: Row[] = ["2026-01", "2026-02", "2026-03"].map((mes, index) => ({
  mes,
  alunos: index,
  grupo: "A",
  outros: 1,
}));
const result: Result = {
  name: "total",
  rows,
  total: rows.length,
  filters: {},
  cut: false,
  columns: [
    { name: "mes", type: "text" },
    { name: "grupo", type: "text" },
    { name: "alunos", type: "number" },
    { name: "outros", type: "number" },
    { name: "valor_reais", type: "number" },
    { name: "parte", type: "number", unit: "%" },
    { name: "frequencia", type: "number" },
    ...["aa", "bb", "cc"].map((name) => ({ name, type: "number" as const })),
  ],
  measures: { alunos: "people", outros: "count", aa: "count", bb: "count", cc: "count" },
};
/** The piece as delivered: its totals go to the screen, never to the history. */
function delivered(piece: object, data = rows): object {
  const asked = piece as { y: string; extra?: string[] };
  const measured = [asked.y, ...(asked.extra ?? [])].map((name) => [
    name,
    data.reduce((sum, row) => sum + Number(row[name] ?? 0), 0),
  ]);
  return { ...piece, measureTotals: Object.fromEntries(measured) as object };
}
function read(
  piece: object,
  options: { stored?: boolean; data?: Row[]; shares?: boolean } = {},
): Promise<Decoded> {
  const data = options.data ?? rows;
  const conversation = {
    result: () =>
      Promise.resolve({
        ...result,
        // Percentages are parts of one whole only when share calculated them.
        ...(options.shares ? { name: "calcular", additive: ["parte", "frequencia"] } : {}),
        rows: data,
        total: data.length,
      }),
    deliver: (text: string) => Promise.resolve({ text, unknown: [] }),
  };
  return decode(JSON.stringify({ parts: [{ type: "text", text: "Alunos" }, piece] }), {
    conversation,
    results: new Map(),
    stored: options.stored ?? false,
  });
}
for (const form of chartForms) {
  void test("preserves the requested " + form + " in delivery and storage", async () => {
    const piece = {
      ...chart,
      form,
      split: ["heatmap", "stacked-100"].includes(form) ? "grupo" : null,
      extra: ["stacked", "combo"].includes(form) ? ["outros"] : [],
    };
    // Every full bar needs something to divide.
    const data = form === "stacked-100" ? rows.map((row) => ({ ...row, alunos: 2 })) : rows;
    const decoded = await read(piece, { data });
    assert.deepEqual(decoded.answer[1], delivered(piece, data));
    assert.deepEqual(JSON.parse(decoded.masked), { parts: [decoded.answer[0], piece] });
  });
}
void test("infers a mark only for previously stored charts without new fields", async () => {
  const fresh = await read(legacy);
  const months = await read(legacy, { stored: true });
  const pair = await read(legacy, { stored: true, data: rows.slice(0, 2) });
  const unknown = await read({ ...chart, form: "other" }, { stored: true });
  const inline = await read({ ...chart, rows });
  assert.equal(fresh.answer[1], null);
  assert.deepEqual(months.answer[1], delivered({ ...chart, form: "line" }));
  assert.deepEqual(pair.answer[1], delivered(chart, rows.slice(0, 2)));
  assert.equal(unknown.answer[1], null);
  assert.equal(inline.answer[1], null);
});
const many = Array.from({ length: 9 }, (_item, index) => ({
  mes: String(index),
  grupo: String(index),
  alunos: 1,
}));
const twoClasses = (column: string, values: number[]): Row[] =>
  values.map((value, index) => ({ mes: "Turma " + String(index), [column]: value }));
const invalid: [object, RegExp, Row[]?, boolean?][] = [
  [{ ["y"]: "grupo" }, /numérico/],
  [{}, /vazio/, []],
  [{ form: "pie" }, /2 a 8/, rows.slice(0, 1)],
  [{ form: "ring" }, /2 a 8/, many],
  [{ form: "pie" }, /distintas/, [...rows, rows[0]!]],
  [{ form: "ring" }, /não negativos/, many.slice(0, 2).map((row) => ({ ...row, alunos: -1 }))],
  [{ form: "pie" }, /maior que zero/, rows.map((row) => ({ ...row, alunos: 0 }))],
  [{ form: "pie", extra: ["outros"] }, /apenas x e y/],
  [{ form: "ring", split: "grupo" }, /apenas x e y/],
  [{ form: "line", ["x"]: "grupo" }, /data ou mês/],
  [{ form: "area", ["x"]: "grupo" }, /data ou mês/],
  [{ form: "line" }, /data ou mês/, [{ mes: "2026-02-30", alunos: 1 }]],
  [{ form: "area" }, /data ou mês/, [{ mes: "2026-13", alunos: 1 }]],
  [{ form: "stacked" }, /split ou extra/],
  [{ split: "grupo", extra: ["outros"] }, /nunca os dois/],
  [{ extra: ["outros", "aa", "bb", "cc"] }, /até 3/],
  [{ extra: ["grupo"] }, /numéricas/],
  [{ extra: ["valor_reais"] }, /mesma unidade/],
  [{ extra: ["alunos"] }, /repita/],
  [{ split: "ausente" }, /inexistente/],
  [{ extra: ["ausente"] }, /inexistente/],
  [
    { ["y"]: "frequencia", split: "grupo" },
    /até 8/,
    many.map((row) => ({ ...row, frequencia: 1 })),
  ],
  [{ split: "grupo" }, /repetido/, [...rows, rows[0]!]],
  [{ form: "ring", ["y"]: "parte" }, /não somam 100%/, twoClasses("parte", [90, 85]), true],
  [
    { form: "pie", ["y"]: "frequencia" },
    /não somam 100%/,
    twoClasses("frequencia", [0.9, 0.85]),
    true,
  ],
  [{ form: "line" }, /uma vez/, [...rows, rows[0]!]],
  [{ form: "area" }, /uma vez/, [...rows, rows[0]!]],
  [{}, /nenhum valor/, rows.map((row) => ({ ...row, alunos: null }))],
  [{ form: "line" }, /nenhum valor/, rows.map((row) => ({ ...row, alunos: null }))],
];
for (const [index, [fields, reason, data = rows, shares = false]] of invalid.entries()) {
  void test(`explains chart refusal ${index}: ${reason.source}`, async () => {
    const decoded = await read({ ...chart, ...fields }, { data, shares });
    assert.equal(decoded.answer[1], null);
    assert.match(decoded.problems[0]!, reason);
  });
}
void test("accepts eight categories, eight series and three extra measures at the limits", async () => {
  const data = many.slice(0, 8).map((row) => ({ ...row, aa: 1, bb: 2, cc: 3 }));
  for (const fields of [{ form: "pie" }, { split: "grupo" }, { extra: ["aa", "bb", "cc"] }]) {
    const piece = { ...chart, ...fields };
    const decoded = await read(piece, { data });
    assert.deepEqual(decoded.answer[1], delivered(piece, data));
  }
});
void test("accepts percentages of one whole, a zero, and a month without a value", async () => {
  const shares = { ...chart, form: "ring", ["y"]: "parte" };
  const data = twoClasses("parte", [60, 40]);
  const whole = await read(shares, { data, shares: true });
  assert.deepEqual(whole.answer[1], delivered(shares, data));
  const line = { ...chart, form: "line" };
  const months = rows.map((row, index) => ({ ...row, alunos: index === 0 ? 0 : null }));
  const sparse = await read(line, { data: months });
  assert.deepEqual(sparse.answer[1], delivered(line, months));
});
const teachers = (count: number): Row[] =>
  Array.from({ length: count }, (_item, index) => ({
    mes: "Professor Exemplo " + String(index),
    alunos: index,
  }));
for (const [name, data, form] of [
  ["twenty long names", teachers(20), "bar-horizontal"],
  ["three long names", teachers(3), "bar"],
  ["a month that comes twice", [...rows, rows[0]!], "bar"],
] satisfies [string, Row[], string][]) {
  void test("opens an old chart over " + name + " as " + form, async () => {
    const decoded = await read(legacy, { stored: true, data });
    assert.deepEqual(decoded.answer[1], delivered({ ...chart, form }, data));
  });
}
void test("allows repeated x in different series", async () => {
  const piece = { ...chart, form: "stacked", split: "grupo" };
  const data = [...rows, { ...rows[0]!, grupo: "B" }];
  const decoded = await read(piece, { data });
  assert.deepEqual(decoded.answer[1], delivered(piece, data));
});
const band = (birth: string | null): string =>
  ageBand(studentAge(birth ? new Date(birth) : null, "2026-12-17")).label;
void test("matches Analytics at birthdays and for missing dates", () => {
  assert.equal(band(null), "Não informada");
  assert.equal(band("2026-12-18"), "Não informada");
  assert.equal(band("2014-12-18"), "Crianças");
  assert.equal(band("2014-12-17"), "Adolescentes");
  assert.equal(band("2008-12-18"), "Adolescentes");
  assert.equal(band("2008-12-17"), "Adultos");
});
