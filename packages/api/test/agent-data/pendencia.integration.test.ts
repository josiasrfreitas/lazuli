import assert from "node:assert/strict";
import { after, it } from "node:test";
import { db } from "@lazuli/db";
import { readFacts, validateFacts, projectFacts } from "../../src/agent-data/index.js";
import { runDataset, type JsonValue } from "@lazuli/api";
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
    assert.deepEqual(result.model.rows, result.rows);
    if (role === "SYSTEM_ADMIN") assert.ok(!result.analysis?.coverage);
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
    const request = validateFacts(
      { staffUser: context.staffUser, client: "chat" },
      { dataset: "recebiveis", measures: ["pendencia.total"], groupBy: [] },
    );
    assert.ok(request);
    const rows = await readFacts({
      db: transaction.$kysely,
      today: "2026-12-14",
      request,
      pending: snapshot,
    });
    const answer = projectFacts({ ...request, pending: snapshot }, rows);
    assert.equal(answer.status, "ok");
    assert.deepEqual(answer.rows, [{ "pendencia.total": snapshot.rows.length }]);
    assert.deepEqual(answer.model.rows, answer.rows);
    assert.deepEqual(answer.analysis?.coverage?.unavailable, ["Score baixo"]);
    assert.deepEqual(answer.analysis.coverage.filtered, []);
    await assert.rejects(
      readPendingSnapshot(database, { ...context, target: "Score baixo" }),
      /Consulta indisponível/u,
    );
  });
});
void it("groups opening ages without overlaps and excludes undated items from averages", async () => {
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

void it("identifies restricted and filtered queues locally without exposing them to the model", async () => {
  const result = await runDataset(
    { db, staffUser: staff("SECRETARY"), client: "chat", now },
    {
      dataset: "recebiveis",
      measures: ["pendencia.total"],
      groupBy: [],
      filters: [{ column: "grupo", operator: "eq", value: "Score baixo" }],
    },
  );
  assert.equal(result.status, "ok");
  assert.ok(result.analysis?.coverage?.restricted.includes("Aulas sem registro"));
  assert.ok(result.analysis?.coverage?.filtered.includes("Ocorrências pendentes"));
  assert.ok(!result.analysis?.coverage?.filtered.includes("Score baixo"));
  assert.doesNotMatch(JSON.stringify(result.model), /Aulas sem registro/u);
});

void it("accounts for individual items excluded by filters, entity axes and a row limit", async () => {
  const pending = {
    rows: [
      { grupo: "Ocorrências pendentes", days: 8, urgencia: "Crítica" as const },
      { grupo: "Ocorrências pendentes", days: 31, urgencia: "Crítica" as const },
      { grupo: "Score baixo", days: 45, urgencia: "Informativa" as const },
    ],
    unavailable: [],
    restricted: [],
    filtered: [],
  };
  const identity = { staffUser: staff("ADMIN"), client: "chat" } as const;
  const base = { dataset: "recebiveis", measures: ["pendencia.total"], groupBy: ["grupo"] };
  for (const [input, expected] of [
    [
      { ...base, filters: [{ column: "dias_abertos", operator: "gt", value: 30 }] },
      ["Ocorrências pendentes"],
    ],
    [{ ...base, limit: 1, sort: { column: "grupo", direction: "asc" } }, ["Score baixo"]],
    [{ ...base, groupBy: ["docente_responsavel"] }, ["Ocorrências pendentes", "Score baixo"]],
  ] satisfies [JsonValue, string[]][]) {
    const request = validateFacts(identity, input);
    assert.ok(request);
    const rows = await readFacts({ db: db.$kysely, today: "2026-12-14", request, pending });
    const result = projectFacts({ ...request, pending }, rows);
    assert.equal(result.status, "ok");
    assert.deepEqual(result.analysis?.coverage?.filtered, expected);
    assert.doesNotMatch(JSON.stringify(result), /_positions/u);
  }
});
