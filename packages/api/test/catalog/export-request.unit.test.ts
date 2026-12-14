import { storedArtifactAccess } from "../../src/reports/artifact-access.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCaller } from "@lazuli/api";
import { tableExportPayloadSchema } from "@lazuli/job-contracts";
import { staff, unreachableDatabase } from "../support/catalog-probes.js";
import { pendingItem, sessionFor } from "../support/catalog-fixtures.js";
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

void test("saved classes survive demotion and malformed metadata requires all classes", () => {
  const saved = { ...request, writtenCapabilities: ["teacher-performance"], systemOnly: false };
  for (const role of ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"] as const) {
    for (const value of [saved, null, { ...saved, input: { rows: [] }, writtenCapabilities: [] }]) {
      assert.equal(
        storedArtifactAccess(role, { kind: "CATALOG_XLSX", exportRequest: value }),
        role === "ADMIN" || role === "SYSTEM_ADMIN",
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
