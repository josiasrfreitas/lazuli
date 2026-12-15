import { storedArtifactAccess } from "../../src/reports/artifact-access.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCaller } from "@lazuli/api";
import { tableExportPayloadSchema } from "@lazuli/job-contracts";
import { staff, unreachableDatabase } from "../support/catalog-probes.js";
import { pendingItem, sessionFor } from "../support/catalog-fixtures.js";
import { generateCatalogExport } from "../../src/catalog/generate.js";
import { recordingReads } from "../support/catalog-reads.js";
import { planExport } from "../../src/catalog/export.js";

const request = {
  key: "indicadores_pedagogicos",
  input: { groupBy: ["professor"] },
  title: "Alunos",
  chart: { category: "professor", series: [{ column: "alunos", kind: "bar" as const }] },
};
for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const) {
  for (const client of ["app", "chat", "cli"] as const) {
    void test(`catalog export ${role} via ${client}`, async () => {
      const allowed = client === "app" && (role === "ADMIN" || role === "SYSTEM_ADMIN");
      const plan = planExport(sessionFor(role, { client }), request);
      assert.equal(plan.status, allowed ? "allowed" : "denied");
      if (plan.status === "allowed")
        assert.deepEqual(plan.writtenCapabilities, ["teacher-performance"]);
      if (!allowed)
        await assert.rejects(
          createCaller({
            db: unreachableDatabase,
            staffUser: staff(role),
            client,
          }).catalog.requestExport(request),
          { code: "FORBIDDEN" },
        );
    });
  }
  void test(`pending spreadsheet as ${role}`, () => {
    assert.equal(
      planExport(sessionFor(role, { client: "app" }), {
        key: pendingItem.key,
        title: "Teste",
        chart: null,
      }).status,
      role === "SYSTEM_ADMIN" ? "allowed" : "denied",
    );
  });
}
void test("rejects browser values, extra keys, unavailable and nonnumeric columns before dispatch", async () => {
  const caller = createCaller({ db: unreachableDatabase, staffUser: staff("ADMIN") });
  for (const patch of [
    { rows: [] },
    { input: { rows: [] } },
    { chart: { ...request.chart, values: [] } },
    { chart: { ...request.chart, category: "faixa_etaria" } },
    { chart: { ...request.chart, series: [{ column: "professor", kind: "line" }] } },
  ]) {
    await assert.rejects(caller.catalog.requestExport({ ...request, ...patch } as never), {
      code: "BAD_REQUEST",
    });
  }
});
void test("spreadsheet job accepts only an artifact identifier", () => {
  const payload = { artifactId: "4fbca9ba-4f16-4c8c-9257-a08070685682" };
  assert.deepEqual(tableExportPayloadSchema.parse(payload), payload);
  assert.equal(tableExportPayloadSchema.safeParse({ ...payload, request }).success, false);
});

void test("saved classes survive demotion and malformed metadata requires SYSTEM_ADMIN", () => {
  const saved = { ...request, writtenCapabilities: ["teacher-performance"], systemOnly: false };
  for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const) {
    for (const value of [saved, null, { ...saved, input: { rows: [] }, writtenCapabilities: [] }]) {
      assert.equal(
        storedArtifactAccess(role, { kind: "CATALOG_XLSX", exportRequest: value }),
        role === "SYSTEM_ADMIN" || (role === "ADMIN" && value === saved),
      );
    }
    assert.equal(
      storedArtifactAccess(role, {
        kind: "CATALOG_XLSX",
        exportRequest: { ...saved, systemOnly: true },
      }),
      role === "SYSTEM_ADMIN",
    );
  }
});

void test("a gated filter or visible financial column adds the financial class", () => {
  const base = { key: "teste_alunos", title: "Alunos", chart: null };
  for (const role of ["SECRETARY", "COORDINATOR"] as const) {
    const session = sessionFor(role, { client: "app" });
    const result = planExport(session, base);
    assert.equal(result.status, "allowed");
    assert.deepEqual(
      result.writtenCapabilities,
      role === "SECRETARY" ? [] : ["contracts-receivables"],
    );
    const filtered = planExport(session, { ...base, input: { filters: { situacao: "em_dia" } } });
    assert.equal(filtered.status, role === "SECRETARY" ? "denied" : "allowed");
  }
});

const baseFile = { title: "A", chart: null, systemOnly: false, writtenCapabilities: [] };
void test("ADMIN cannot read an incomplete system-only record or a removed item", () => {
  for (const exportRequest of [
    { systemOnly: true },
    { ...baseFile, key: "removed" },
    { ...baseFile, key: "vagas_turmas" },
  ]) {
    const file = { kind: "CATALOG_XLSX" as const, exportRequest };
    assert.equal(storedArtifactAccess("ADMIN", file), false);
    assert.equal(storedArtifactAccess("SYSTEM_ADMIN", file), true);
  }
});

void test("ADMIN reads receita_mensal with empty saved classes because current requirements are rechecked, SECRETARY and COORDINATOR cannot", () => {
  const file = {
    kind: "CATALOG_XLSX" as const,
    exportRequest: { ...baseFile, key: "receita_mensal" },
  };
  assert.equal(storedArtifactAccess("ADMIN", file), true);
  assert.equal(storedArtifactAccess("SECRETARY", file), false);
  assert.equal(storedArtifactAccess("COORDINATOR", file), false);
});

void test("download enforces today's listing, dimension, filter and historical classes", () => {
  const retention = { ...baseFile, key: "retencao_semestral" };
  for (const exportRequest of [
    { ...baseFile, key: "parcelas_vencidas" },
    { ...retention, input: { groupBy: ["professor"] } },
    { ...retention, input: { filters: { professor: "Teste" } } },
    { ...retention, writtenCapabilities: ["staff-records"] },
  ]) {
    assert.equal(
      storedArtifactAccess("COORDINATOR", { kind: "CATALOG_XLSX", exportRequest }),
      false,
    );
  }
  assert.equal(
    storedArtifactAccess("SECRETARY", { kind: "CATALOG_XLSX", exportRequest: retention }),
    true,
  );
});

void test("records an item-only staff requirement", () => {
  const plan = planExport(sessionFor("ADMIN", { client: "app" }), {
    key: "teste_colaboradores",
    chart: null,
    title: "Equipe",
  });
  assert.equal(plan.status, "allowed");
  assert.deepEqual(plan.writtenCapabilities, ["staff-records"]);
});

void test("records a teacher filter even when grouped only by school", () => {
  const plan = planExport(sessionFor("ADMIN", { client: "app" }), {
    key: "retencao_semestral",
    input: { filters: { professor: "Teste" } },
    chart: null,
    title: "Escola",
  });
  assert.equal(plan.status, "allowed");
  assert.deepEqual(plan.writtenCapabilities, ["teacher-performance"]);
});

void test("records the listing's additional revenue requirement", () => {
  const plan = planExport(sessionFor("ADMIN", { client: "app" }), {
    key: "parcelas_vencidas",
    chart: null,
    title: "Parcelas",
  });
  assert.equal(plan.status, "allowed");
  assert.deepEqual(plan.writtenCapabilities, ["contracts-receivables", "revenue-totals"]);
});

void test("combines distinct item, export, filter and column classes", () => {
  const session = sessionFor("SYSTEM_ADMIN", { client: "app" });
  const item = session.items.find((entry) => entry.key === "teste_alunos");
  assert.ok(item);
  const isolated = {
    ...session,
    items: [
      {
        ...item,
        requires: ["staff-records" as const],
        export: { requires: ["expenses" as const] },
        filters: { perfil: { label: "Perfil", requires: ["teacher-performance" as const] } },
      },
    ],
  };
  const plan = planExport(isolated, {
    key: item.key,
    title: "Teste",
    chart: null,
    input: { filters: { perfil: "Teste" } },
  });
  assert.equal(plan.status, "allowed");
  assert.deepEqual(plan.writtenCapabilities, [
    "staff-records",
    "expenses",
    "teacher-performance",
    "contracts-receivables",
  ]);
});

void test("Quem mais deve ranks payer IDs before limiting and keeps every installment", async () => {
  function installment(id: string, name: string, cents: number) {
    return {
      payer: { id, name },
      beneficiaries: [],
      dueDate: "2026-11-03",
      ledger: { overdueDays: 40, collectibleRemainingCents: cents },
    };
  }
  const rows = Array.from({ length: 1000 }, (_, index) =>
    installment(String(index), "Homônimo", 10000),
  );
  rows.push(installment("top", "Maior", 9000), installment("top", "Maior", 9000));
  const { reads } = recordingReads({ "finance.overdueList": () => ({ rows }) });
  const session = sessionFor("ADMIN", { client: "app", reads });
  const report = {
    key: "parcelas_vencidas",
    title: "Quem mais deve",
    chart: null,
    input: {},
    topPayers: 5,
  };
  const ordinary = await generateCatalogExport(session, {
    key: report.key,
    title: report.title,
    chart: null,
    input: { sort: { column: "saldo", direction: "desc" } },
  });
  assert.equal(ordinary.rows.length, 1000);
  assert.ok(ordinary.rows.every((row) => row.saldo === 100));
  const data = await generateCatalogExport(session, report);
  assert.deepEqual(data.writtenCapabilities, ordinary.writtenCapabilities);
  assert.equal(data.rows.length, 6);
  assert.deepEqual(
    data.rows.map(({ pagador, saldo }) => [pagador, saldo]),
    [["Maior", 90], ["Maior", 90], ...Array.from({ length: 4 }, () => ["Homônimo", 100])],
  );
  assert.deepEqual(data.filters, []);
  rows.push(...Array.from({ length: 1000 }, () => installment("top", "Maior", 100)));
  const large = await generateCatalogExport(session, report);
  assert.equal(large.rows.length, 1006);
});

void test("Quem mais deve breaks fifth-place ties by payer ID in either input order", async () => {
  const installment = (id: string, cents: number) => ({
    payer: { id, name: "Homônimo" },
    dueDate: "2026-11-03",
    beneficiaries: [],
    ledger: { overdueDays: 40, collectibleRemainingCents: cents },
  });
  const input = [
    ...Array.from({ length: 4 }, (_, index) => installment(String(index), 20000)),
    installment("a", 5000),
    installment("a", 5000),
    installment("b", 10000),
  ];
  for (const rows of [input, input.toReversed()]) {
    const { reads } = recordingReads({ "finance.overdueList": () => ({ rows }) });
    const session = sessionFor("ADMIN", { client: "app", reads });
    const data = await generateCatalogExport(session, {
      key: "parcelas_vencidas",
      title: "Quem mais deve",
      chart: null,
      topPayers: 5,
    });
    assert.deepEqual(
      data.rows.slice(4).map((row) => row.saldo),
      [50, 50],
    );
  }
});
