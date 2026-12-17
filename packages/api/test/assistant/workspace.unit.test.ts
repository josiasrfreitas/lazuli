import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import assert from "node:assert/strict";
import { it, mock } from "node:test";

import { calculate } from "../../src/assistant/calculation/index.js";
import { Busy } from "../../src/assistant/calculation/busy.js";
import { Slots } from "../../src/assistant/calculation/slots.js";
import { Workspace, withinLimits } from "../../src/assistant/calculation/workspace.js";
import type { Result } from "../../src/assistant/result.js";

const table: Result = {
  name: "r1",
  filters: {},
  cut: false,
  total: 2,
  columns: [
    { name: "valor_reais", type: "number" },
    { name: "parcela", type: "text" },
  ],
  rows: [
    { valor_reais: 3, parcela: "P1" },
    { valor_reais: 5, parcela: "P2" },
  ],
};
for (const sql of [
  "ATTACH DATABASE 'other' AS r1",
  "PRAGMA table_info(r1)",
  "SELECT load_extension('other') FROM r1",
  "WITH RECURSIVE t(x) AS (SELECT 1 FROM r1 UNION ALL SELECT x+1 FROM t) SELECT * FROM t",
  "SELECT * FROM r1; DELETE FROM r1",
]) {
  void it("denies " + sql.split(" ").slice(0, 2).join(" "), async () => {
    assert.deepEqual(await new Workspace([table]).query(sql), { status: "denied" });
  });
}

void it("limits SQL, input tables and output text", async () => {
  assert.equal(withinLimits(Array.from({ length: 11 }, () => table)), false);
  assert.equal(
    withinLimits([{ ...table, rows: Array.from({ length: 30001 }, () => ({})) }]),
    false,
  );
  assert.equal(
    withinLimits([{ ...table, columns: Array.from({ length: 257 }, () => table.columns[0]!) }]),
    false,
  );
  const workspace = new Workspace([table]);
  const longQuery = await workspace.query("SELECT '" + "a".repeat(10000) + "' AS big FROM r1");
  const longCell = await workspace.query("SELECT '" + "a".repeat(4097) + "' AS big FROM r1");
  assert.equal(longQuery.status, "denied");
  assert.equal(longCell.status, "columns");
});

void it("reports the unknown column without echoing the statement", async () => {
  const result = await new Workspace([table]).query("SELECT missing FROM r1 WHERE parcela='P1'");
  assert.deepEqual(result, {
    status: "invalid",
    hint: "Coluna inexistente. Use uma das colunas da fonte ou renomeie a expressão antes de referenciá-la: missing",
  });
});

void it("preserves currency and traces installments from the filtered rows", async () => {
  const result = await calculate(
    { ids: ["r1"], sql: "SELECT SUM(valor_reais) AS total FROM r1 WHERE valor_reais > 3" },
    { results: new Map([["r1", table]]), engine: "sql" },
  );
  assert.deepEqual(result.rows, [{ total_reais: 5 }]);
  assert.deepEqual(result.installments, ["P2"]);
});

void it("cancels and expires queued queries without borrowing a third slot", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const slots = new Slots();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = slots.run(undefined, () => held);
  const second = slots.run(undefined, () => held);
  const controller = new AbortController();
  const queued = slots.run(controller.signal, () => Promise.resolve(3));
  controller.abort();
  await assert.rejects(queued, { name: "AbortError" });
  const expired = slots.run(undefined, () => Promise.resolve(4));
  context.mock.timers.tick(2000);
  await assert.rejects(expired, Busy);
  const next = slots.run(undefined, () => Promise.resolve(5));
  release();
  await Promise.all([first, second]);
  assert.equal(await next, 5);
});

void it("aborts a running child and accepts another query", async () => {
  const controller = new AbortController();
  const running = new Workspace([table], controller.signal).query("SELECT * FROM r1");
  controller.abort();
  await assert.rejects(running, { name: "AbortError" });
  const next = await new Workspace([table]).query(
    "WITH source AS (SELECT * FROM r1) SELECT COUNT(*) AS total FROM source",
  );
  assert.deepEqual(next, {
    status: "ok",
    rows: [{ total: 2 }],
    columns: ["total"],
    truncated: false,
  });
});
void it("restores both permits when two running queries expire", async () => {
  const workspace = new Workspace([table]);
  const unbounded =
    "WITH numbers(n) AS (SELECT 1 FROM r1 UNION ALL SELECT n+1 FROM numbers) SELECT SUM(n) AS n FROM numbers";
  const expired = await Promise.all([workspace.query(unbounded), workspace.query(unbounded)]);
  assert.deepEqual(
    expired.map((result) => result.status),
    ["timeout", "timeout"],
  );
  await verifyBothPermits(workspace);
});

void it("restores both permits when child creation fails", async (context) => {
  const workspace = new Workspace([table]);
  const failure = new Error("child unavailable");
  const spawn = context.mock.method(childProcess, "fork", () => {
    throw failure;
  });
  syncBuiltinESMExports();
  try {
    const pending = [workspace.query("SELECT * FROM r1"), workspace.query("SELECT * FROM r1")];
    await Promise.all(pending.map(async (item) => assert.rejects(item, failure)));
  } finally {
    spawn.mock.restore();
    syncBuiltinESMExports();
  }
  await verifyBothPermits(workspace);
});
async function verifyBothPermits(workspace: Workspace): Promise<void> {
  const spy = mock.method(childProcess, "fork");
  syncBuiltinESMExports();
  try {
    const pending = [workspace.query("SELECT * FROM r1"), workspace.query("SELECT * FROM r1")];
    const launched = spy.mock.callCount();
    const results = await Promise.all(pending);
    assert.equal(launched, 2);
    assert.deepEqual(
      results.map((result) => result.status),
      ["ok", "ok"],
    );
  } finally {
    spy.mock.restore();
    syncBuiltinESMExports();
  }
}
