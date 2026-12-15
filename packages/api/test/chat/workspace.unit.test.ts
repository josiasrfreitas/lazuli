import { test } from "node:test";
import assert from "node:assert/strict";
import { Conversation } from "../../scripts/espaco/calculate.js";
import type { Table } from "../../scripts/espaco/workspace.js";
const data: Table = {
  name: "turmas",
  columns: [
    { name: "turma", type: "text" },
    { name: "vagas", type: "number" },
  ],
  rows: [
    { turma: "T1", vagas: 3 },
    { turma: "T2", vagas: 7 },
  ],
};
for (const engine of ["sql", "steps"] as const) {
  test(engine + " calcula apenas com resultados explícitos e vigentes", async () => {
    const c = new Conversation("a");
    const expr =
      engine === "sql"
        ? "SELECT turma,vagas FROM r1 ORDER BY vagas DESC LIMIT 1"
        : JSON.stringify({ source: "r1", order: { column: "vagas", direction: "desc", limit: 1 } });
    assert.equal((await c.calculate("a", engine, ["r1"], expr)).status, "denied");
    assert.throws(() => c.keep("a", data, true));
    c.keep("a", data);
    const result = await c.calculate("a", engine, ["r1"], expr);
    assert.equal(result.status, "ok");
    assert.deepEqual(result.rows, [data.rows[1]]);
    assert.ok(!JSON.stringify(c.audit).includes("T2"));
    assert.notEqual((await c.calculate("b", engine, ["r1"], expr)).status, "ok");
    assert.notEqual((await c.calculate("a", engine, ["r1"], expr)).status, "ok");
  });
  test(engine + " limita a amostra e mantém texto como dado", async () => {
    const c = new Conversation("a");
    c.keep("a", { ...data, rows: Array(120).fill({ turma: "Nota interna", vagas: 1 }) });
    const result = await c.calculate(
      "a",
      engine,
      ["r1"],
      engine === "sql" ? "SELECT * FROM r1" : '{"source":"r1"}',
    );
    assert.equal(result.status, "ok");
    assert.equal(result.rows.length, 100);
    assert.ok(result.truncated);
    assert.equal(result.rows[0]?.turma, "Nota interna");
  });
}
