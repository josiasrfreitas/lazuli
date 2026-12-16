import assert from "node:assert/strict";
import test from "node:test";
import { groupList, remember } from "./group-memory.js";
import type { Result, Results } from "./contract.js";
import { calcular } from "../calcular/index.js";

test("retains complete data, filters, row meaning and original clock across a detour", async () => {
  const results: Results = new Map();
  const base: Result = {
    name: "turmas",
    meaning: "Turma",
    filters: { semestre: "2026.2" },
    rows: Array.from({ length: 50 }, (_, i) => ({ turno: i < 45 ? "tarde" : "noite", vagas: i })),
    columns: [
      { name: "turno", type: "text" },
      { name: "vagas", type: "number" },
    ],
    cut: false,
    total: 50,
  };
  function save(result: Result, input: unknown, tool = "consultar") {
    const id = "r" + (results.size + 1);
    remember(id, result, { input, tool, ms: 0 }, results);
    results.set(id, result);
  }
  save(base, {});
  async function compute(parent: string, step: unknown) {
    const input = { ids: [parent], steps: JSON.stringify([step]) };
    save(await calcular(input, results, "steps"), input, "calcular");
  }
  await compute("r1", { op: "filter", column: "turno", test: "eq", value: "noite" });
  assert.equal(results.get("r2")?.total, 5);
  save({ ...base, name: "horarios", meaning: "Horário" }, {});
  await compute("r2", { op: "filter", column: "vagas", test: "gt", value: 47 });
  assert.equal(results.get("r4")?.total, 2);
  await compute("r4", { op: "group", by: ["turno"], metrics: { n: "count" } });
  assert.match(
    groupList(results),
    /r5 · Uma linha por turno · 1 linha .*2026.2.*turno noite.*vagas > 47/,
  );
  await compute("r4", { op: "filter", column: "vagas", test: "gt", value: 50 });
  assert.match(groupList(results), /r6 · Turma · 0 linhas/);
  assert.deepEqual(results.get("r6")?.group?.readAt, base.group?.readAt);
  assert.doesNotMatch(groupList(results), /\nr1 ·/);
  assert.equal(groupList(new Map()), "");
});
