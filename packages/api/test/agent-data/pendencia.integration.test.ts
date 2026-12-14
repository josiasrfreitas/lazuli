import assert from "node:assert/strict";
import { after, it } from "node:test";
import { db } from "@lazuli/db";
import { runDataset } from "@lazuli/api";
import { pendingLabels, readPendingSnapshot } from "../../src/dashboard/index.js";
import { readPendingWork } from "../../src/dashboard/pending-work.js";
import { staff } from "../support/catalog-probes.js";
void after(() => db.$disconnect());
const now = new Date("2026-12-14T15:00:00Z");
for (const role of ["SYSTEM_ADMIN", "COORDINATOR", "SECRETARY"] as const) {
  void it("reconciles all current queues for " + role, async (context) => {
    const staffUser = staff(role);
    const groups = await readPendingWork({ db, staffUser, now });
    assert.deepEqual(
      groups.filter((group) => group.failed).map((group) => group.key),
      [],
    );
    const start = performance.now();
    const result = await runDataset(
      { db, staffUser, now, client: "chat" },
      { dataset: "recebiveis", groupBy: ["grupo"], measures: ["pendencia.total"] },
    );
    assert.equal(result.status, "ok");
    context.diagnostic(
      String(groups.reduce((sum, group) => sum + group.count, 0)) +
        " items in " +
        String(Math.round(performance.now() - start)) +
        " ms",
    );
    assert.ok(!result.model.unavailable);
    assert.deepEqual(
      Object.fromEntries(result.rows.map((row) => [row.grupo, row["pendencia.total"]])),
      Object.fromEntries(
        groups
          .filter((group) => group.count)
          .map((group) => [pendingLabels[group.key], group.count]),
      ),
    );
  });
}

void it("recovers from a failed queue inside the read-only transaction", async () => {
  await db.$transaction(async (transaction) => {
    await transaction.$executeRaw`SET TRANSACTION READ ONLY`;
    const database = new Proxy(transaction, {
      get(target, key) {
        if (key === "studentHealthPending")
          return {
            count: () => transaction.$queryRaw`select 1/0`,
            findMany: () => Promise.resolve([]),
          };
        return target[key as keyof typeof target];
      },
    });
    const context = { staffUser: staff("SECRETARY"), now };
    const snapshot = await readPendingSnapshot(database, { ...context, target: undefined });
    assert.deepEqual(snapshot.unavailable, ["Score baixo"]);
    await assert.rejects(
      readPendingSnapshot(database, { ...context, target: "Score baixo" }),
      /Consulta indisponível/u,
    );
  });
});
void it("groups opening ages without overlaps and excludes undated items from averages", async () => {
  const { readFacts, validateFacts } = await import("../../src/agent-data/index.js");
  const request = validateFacts(
    { staffUser: staff("ADMIN"), client: "chat" },
    {
      dataset: "recebiveis",
      groupBy: ["idade_faixa"],
      measures: ["pendencia.total", "pendencia.dias_abertos"],
      expressions: [{ as: "maior", expr: { fn: "max", args: ["pendencia.dias_abertos"] } }],
    },
  );
  assert.ok(request);
  const rows = await readFacts({
    db: db.$kysely,
    today: "2026-12-14",
    request,
    pending: {
      unavailable: [],
      rows: [null, 0, 7, 8, 30, 31, 90, 91].map((days) => ({
        grupo: "Score baixo",
        urgencia: "Crítica",
        days,
      })),
    },
  });
  assert.deepEqual(
    Object.fromEntries(
      rows.map((row) => [
        row.idade_faixa,
        [row["pendencia.total"], row["pendencia.dias_abertos"], row.maior],
      ]),
    ),
    {
      "Sem data": [1, null, null],
      "0–7": [2, 3.5, 7],
      "8–30": [2, 19, 30],
      "31–90": [2, 60.5, 90],
      "91+": [1, 91, 91],
    },
  );
});
