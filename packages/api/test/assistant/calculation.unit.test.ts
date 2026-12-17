import assert from "node:assert/strict";
import { it } from "node:test";

import { view } from "../../src/assistant/prompt.js";
import { calculate } from "../../src/assistant/calculation/index.js";
import type { Results } from "../../src/assistant/result.js";

function sources(): Results {
  return new Map([
    [
      "r1",
      {
        name: "lista_parcelas",
        filters: { de: "2026-01-01", ate: "2026-01-31" },
        cut: false,
        columns: [
          { name: "aluno", type: "text" },
          { name: "parcela", type: "text" },
          { name: "valor_reais", type: "number" },
          { name: "data", type: "date" },
        ],
        rows: [
          { aluno: "A", parcela: "P1", valor_reais: 0.1, data: "2026-01-01" },
          { aluno: "A", parcela: "P2", valor_reais: 0.2, data: "2026-01-02" },
          { aluno: "B", parcela: "P3", valor_reais: 1, data: "2026-01-02" },
        ],
        total: 3,
      },
    ],
  ]);
}

void it("intersects a group with the source and keeps currency, totals and contributing installments", async () => {
  const result = await calculate(
    {
      ids: ["r1"],
      steps: JSON.stringify([
        { op: "filter", column: "aluno", test: "eq", value: "GRUPO_1" },
        { op: "group", by: ["aluno"], metrics: { total: "sum:valor_reais" } },
      ]),
    },
    { results: sources(), engine: "steps", groups: new Map([["GRUPO_1", new Set(["A", "C"])]]) },
  );
  assert.deepEqual(result.rows, [{ aluno: "A", total_reais: 0.3 }]);
  assert.deepEqual(result.totals, { total_reais: 0.3 });
  assert.deepEqual(result.installments, ["P1", "P2"]);
  assert.equal(result.columns[1]?.unit, "reais");
});

void it("rejects a date outside the original scope after projection", async () => {
  const results = sources();
  results.set(
    "r2",
    await calculate(
      { ids: ["r1"], steps: [{ op: "select", columns: ["data"] }] },
      { results, engine: "steps" },
    ),
  );
  await assert.rejects(
    async () =>
      calculate(
        { ids: ["r2"], steps: [{ op: "filter", column: "data", test: "eq", value: "2026-02-01" }] },
        { results, engine: "steps" },
      ),
    /Fora do recorte não significa zero/,
  );
});

void it("rejects a sum inflated by a many-to-many join", async () => {
  const results = sources();
  results.set("r2", sources().get("r1")!);
  await assert.rejects(
    async () =>
      calculate(
        {
          ids: ["r1", "r2"],
          steps: [
            { op: "join", right: "r2", by: ["aluno"] },
            { op: "group", by: [], metrics: { total: "sum:valor_reais" } },
          ],
        },
        { results, engine: "steps" },
      ),
    /A junção repetiu linhas de valor_reais/,
  );
});

void it("uses ISO dates to group installments by month", async () => {
  const result = await calculate(
    {
      ids: ["r1"],
      steps: [
        { op: "period", column: "data", unit: "month", as: "mes" },
        { op: "group", by: ["mes"], metrics: { amount: "sum:valor_reais" } },
      ],
    },
    { results: sources(), engine: "steps" },
  );
  assert.deepEqual(result.rows, [{ mes: "2026-01", amount_reais: 1.3 }]);
});

void it("rejects different labels for identical group expressions", async () => {
  const metrics = { deve_reais: "sum:valor_reais", vencido_reais: "sum:valor_reais" };
  await assert.rejects(
    async () =>
      calculate(
        { ids: ["r1"], motor: "steps", steps: JSON.stringify([{ op: "group", by: [], metrics }]) },
        { results: sources(), engine: "ladder" },
      ),
    /mesma conta.*filtre antes ou use a coluna própria/iu,
  );
});

void it("allows counts and distinct counts across different columns in one group", async () => {
  const metrics = {
    linhas: "count",
    com_aluno: "count:aluno",
    com_parcela: "count:parcela",
    alunos: "distinct:aluno",
    parcelas: "distinct:parcela",
  };
  const result = await calculate(
    { ids: ["r1"], steps: [{ op: "group", by: [], metrics }] },
    { results: sources(), engine: "steps" },
  );
  assert.deepEqual(result.rows, [
    { linhas: 3, com_aluno: 3, com_parcela: 3, alunos: 2, parcelas: 3 },
  ]);
});

void it("reports every unused result and suggests ways to combine independent reads", async () => {
  const results = sources();
  results.set("r2", results.get("r1")!);
  results.set("r3", results.get("r1")!);
  const group = { op: "group", by: [], metrics: { total: "count" } };
  await assert.rejects(
    calculate({ ids: ["r2", "r1", "r3"], steps: [group] }, { results, engine: "steps" }),
    /r1, r3.*uma chamada por resultado.*join.*totals.*UNION ALL/iu,
  );
  await assert.rejects(
    calculate({ ids: ["r2", "r2"], steps: [group] }, { results, engine: "steps" }),
    /uma vez cada/u,
  );
});

void it("counts only explicit sources in totals and allows repeated use of a source", async () => {
  const results = sources();
  results.set("r2", results.get("r1")!);
  const ids = ["r2", "r1"];
  const metrics = { alunos: "r1:distinct:aluno", parcelas: "r1:count" };
  await assert.rejects(
    calculate({ ids, steps: [{ op: "totals", metrics }] }, { results, engine: "steps" }),
    /r2.*uma chamada por resultado/iu,
  );
  const totals = { op: "totals", metrics: { ...metrics, outras: "r2:count" } };
  const output = await calculate({ ids, steps: [totals] }, { results, engine: "steps" });
  assert.deepEqual(output.rows, [{ alunos: 2, parcelas: 3, outras: 3 }]);
});

void it("recognizes a join on a projected alias with a different right key", async () => {
  const results = sources();
  const first = results.get("r1")!;
  results.set("r2", {
    ...first,
    columns: [{ name: "pessoa", type: "text" }],
    rows: [{ pessoa: "A" }],
    total: 1,
  });
  const join = { op: "join", right: "r2", by: ["aluno"], rightBy: ["pessoa"] };
  const output = await calculate(
    { ids: ["r1", "r2"], steps: [join] },
    { results, engine: "steps" },
  );
  assert.equal(output.total, 2);
});

function classJoin(): Results {
  const results = sources();
  const base = results.get("r1")!;
  results.set("r2", {
    ...base,
    filters: {},
    name: "lista_alunos",
    columns: [
      { name: "aluno", type: "text" },
      { name: "turma", type: "text" },
      { name: "estagio", type: "text" },
      { name: "trilha", type: "text" },
    ],
    rows: [
      { aluno: "A", turma: "T", estagio: "C3", trilha: "X" },
      { aluno: "B", turma: "T", estagio: "C1", trilha: "X" },
    ],
    total: 2,
  });
  results.set("r3", {
    ...base,
    filters: {},
    name: "lista_turmas",
    columns: [
      { name: "turma", type: "text" },
      { name: "estagio", type: "text" },
      { name: "trilha", type: "text" },
    ],
    rows: [{ turma: "T", estagio: "C1", trilha: "X" }],
    total: 1,
  });
  return results;
}
const classIds = ["r1", "r2", "r3"];
const joins = [
  { op: "join", right: "r2", by: ["aluno"] },
  { op: "join", right: "r3", by: ["turma"] },
];
void it("requires an explicit stage when student and class disagree but keeps equal fields usable", async () => {
  const results = classJoin();
  const group = {
    op: "group",
    by: ["turma", "estagio", "trilha"],
    metrics: { alunos: "distinct:aluno" },
  };
  const input = { ids: classIds, steps: [...joins, group] };
  await assert.rejects(calculate(input, { results, engine: "steps" }), /estagio.*r3_estagio.*SQL/u);
  group.by = ["turma", "r3_estagio", "trilha"];
  const grouped = await calculate(input, { results, engine: "steps" });
  assert.deepEqual(grouped.rows, [{ turma: "T", r3_estagio: "C1", trilha: "X", alunos: 2 }]);
  const saved = await calculate({ ids: classIds, steps: joins }, { results, engine: "steps" });
  results.set("r4", saved);
  await assert.rejects(
    calculate(
      { ids: ["r4"], steps: [{ op: "group", by: [], metrics: { alunos: "distinct:estagio" } }] },
      { results, engine: "steps" },
    ),
    /r3_estagio/u,
  );
});
void it("already rejects ambiguous SQL and accepts the qualified class field", async () => {
  const results = classJoin();
  const from =
    " FROM r1 p JOIN r2 a ON p.aluno=a.aluno JOIN r3 t ON t.turma=a.turma GROUP BY t.turma, ";
  const query = (field: string): string =>
    "SELECT t.turma, " + field + ", COUNT(DISTINCT p.aluno) AS alunos" + from + field;
  await assert.rejects(
    calculate({ ids: classIds, sql: query("estagio") }, { results, engine: "sql" }),
    /ambígua/u,
  );
  const out = await calculate(
    { ids: classIds, sql: query("t.estagio") },
    { results, engine: "sql" },
  );
  assert.deepEqual(out.rows, [{ turma: "T", estagio: "C1", alunos: 2 }]);
});

void it("warns the model only when a sort limit splits a tie", async () => {
  const results: Results = new Map([
    [
      "r3",
      {
        name: "lista_notas",
        filters: {},
        cut: false,
        total: 4,
        columns: [
          { name: "aluno", type: "text" },
          { name: "nota", type: "number" },
        ],
        rows: [42, 55, 42, 42].map((nota, index) => ({ aluno: "ALUNO_" + String(index), nota })),
      },
    ],
  ]);
  for (const [direction, limit, tied] of [
    ["asc", 1, true],
    ["asc", 3, false],
    ["desc", 2, true],
    ["desc", 4, false],
  ] as const) {
    const result = await calculate(
      {
        ids: ["r3"],
        motor: "steps",
        steps: JSON.stringify([{ op: "sort", column: "nota", direction, limit }]),
      },
      { results, engine: "ladder" },
    );
    assert.equal(result.rows.length, limit);
    assert.equal(JSON.stringify(view("r4", result)).includes("cortou um empate"), tied);
  }
});
