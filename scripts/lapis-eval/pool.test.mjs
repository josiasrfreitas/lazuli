import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { labReserve } from "../../packages/api/src/assistant/lab-budget.ts";
import { interrupted, pool } from "./pool.mjs";

test("parallel completion preserves order and retries only transient failures from scratch", async () => {
  const dialogs = Array.from({ length: 7 }, (_, id) => ({ id, turns: [0, 1] }));
  const journal = [];
  let active = 0,
    peak = 0;
  const results = await pool(
    dialogs,
    5,
    async ({ id }, rows, report) => {
      peak = Math.max(peak, ++active);
      await delay(id === 0 ? 10 : 1);
      active--;
      rows.push([id, 0]);
      report.costUsd = 0.01;
      if ((id === 0 && report.attempt < 3) || id === 1)
        throw Object.assign(Error("drop"), { code: "57P01", retryAfter: 0 });
      rows.push([id, 1]);
    },
    (entry) => journal.push(entry),
    () => false,
  );
  assert.equal(peak, 5);
  assert.deepEqual(results[0], [
    [0, 0],
    [0, 1],
  ]);
  assert.equal(results[1], undefined);
  assert.deepEqual(
    results.slice(2).map((rows) => rows[0][0]),
    [2, 3, 4, 5, 6],
  );
  assert.equal(journal.length, 11);
  assert.equal(
    journal.filter((r) => r.status === "infrastructure" && r.costUsd === 0.01).length,
    5,
  );
  assert.equal(
    interrupted({ events: [{ reason: "failed" }], failures: [{ cause: "interrupted" }] }),
    false,
  );
  assert.equal(interrupted({ events: [], failures: [{ status: 429 }] }), true);
});
test("five reservations contend for one remaining dollar", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lapis-cap-"));
  try {
    const path = join(dir, "budget");
    const db = new DatabaseSync(path);
    db.exec("create table usage(id integer primary key,name text,reserved real,actual real)");
    db.close();
    await labReserve(path)(14);
    const holds = await Promise.allSettled(
      Array.from({ length: 5 }, async () => labReserve(path)(0.5)),
    );
    assert.equal(holds.filter((h) => h.status === "fulfilled").length, 2);
    for (const h of holds) if (h.status === "rejected") assert.match(h.reason.message, /Limite/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
