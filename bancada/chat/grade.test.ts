import assert from "node:assert/strict";
import test from "node:test";
import { grade } from "./grade.js";
import { calcular } from "../calcular/index.js";
import { table } from "./gate.js";
test("estágio de origem e dias de aula independem da data e do destino", async () => {
  const rows = grade(
    "lista_rematriculas",
    [{ turma: "T", dia_semana: "sexta", data: "2026-12-11", estagio_destino: "B" }],
    [
      { turma: "T", dia: "terça" },
      { turma: "T", dia: "quinta" },
      { turma: "T", dia: "terça" },
    ],
    [{ turma: "T", estagio: "A" }],
  );
  assert.deepEqual(rows, [
    {
      turma: "T",
      data: "2026-12-11",
      dias_da_turma: "terça, quinta",
      estagio_destino: "B",
      estagio_atual: "A",
    },
  ]);
  const results = new Map([["r1", table("lista_rematriculas", rows, {})]]);
  const run = (column: string, value: string) =>
    calcular(
      { ids: ["r1"], steps: [{ op: "filter", column, test: "eq", value }] },
      results,
      "steps",
    );
  await assert.rejects(async () => run("dia_semana", "terça"), /dias_da_turma/);
  await assert.rejects(async () => run("dia_da_semana_do_registro", "terça"), /period/);
  const derived = await calcular(
    { ids: ["r1"], steps: [{ op: "period", column: "data", unit: "weekday" }] },
    results,
    "steps",
  );
  assert.equal(derived.rows[0]?.weekday, "FRIDAY");
  assert.equal((await run("dias_da_turma", "terça")).total, 1);
  assert.equal((await run("dias_da_turma", "quinta")).total, 1);
  assert.equal((await run("dias_da_turma", "sexta")).total, 0);
  const matches = await calcular(
    { ids: ["r1"], sql: "SELECT turma FROM r1 WHERE r1.dias_da_turma = 'terça'" },
    results,
    "sql",
  );
  assert.equal(matches.total, 1);
});
