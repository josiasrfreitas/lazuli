import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { runCatalogKey } from "../../src/catalog/run.js";
import { sessionFor } from "../support/catalog-fixtures.js";
import { CANNED, recordingReads } from "../support/catalog-reads.js";
import type { Profile } from "../support/catalog-probes.js";

function session(
  profile: Profile,
  client: "app" | "chat" = "app",
): ReturnType<typeof sessionFor> & { calls: ReturnType<typeof recordingReads>["calls"] } {
  const { reads, calls } = recordingReads(CANNED);
  return { ...sessionFor(profile, { client, reads }), calls };
}

void describe("indicadores_pedagogicos", () => {
  void it("reads the current semester by age band and returns the panel's numbers unrounded", async () => {
    const admin = session("SECRETARY");
    const result = await runCatalogKey(admin, { key: "indicadores_pedagogicos" });

    assert.deepEqual(admin.calls, [
      { path: "dashboard.pedagogicalPeriods", input: undefined },
      {
        path: "dashboard.pedagogicalIndicators",
        input: { periodId: "00000000-0000-0000-0000-00000000d002", group: "age" },
      },
    ]);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.deepEqual(result.period, {
      kind: "semester",
      name: "2026.2",
      start: "2026-08-01",
      end: "2026-12-20",
    });
    assert.deepEqual(result.rows, [
      {
        faixa_etaria: "Até 11 anos",
        alunos: 12,
        frequencia_pct: 88.123,
        nota_media: 7.5,
        saude_media: 81.25,
        ocorrencias: 3,
      },
      {
        faixa_etaria: "12 a 17 anos",
        alunos: 8,
        frequencia_pct: null,
        nota_media: null,
        saude_media: null,
        ocorrencias: null,
      },
    ]);
    assert.deepEqual(result.model.rows, result.rows);
  });

  void it("groups by teacher for whoever holds teacher-performance, and keeps teachers' names from the model", async () => {
    const admin = session("ADMIN", "chat");
    const result = await runCatalogKey(admin, {
      key: "indicadores_pedagogicos",
      input: { groupBy: ["professor"], period: { semester: "2026.1" } },
    });

    assert.equal(admin.calls[1]?.input?.group, "teacher");
    assert.equal(admin.calls[1]?.input?.periodId, "00000000-0000-0000-0000-00000000d001");
    assert.equal(result.status === "ok" && result.rows[0]?.professor, "Professora Ana");
    assert.equal(result.status === "ok" && /Ana|Beto/u.test(JSON.stringify(result.model)), false);
  });

  void it("refuses grouping by teacher to COORDINATOR before reading anything", async () => {
    const coordinator = session("COORDINATOR");
    const result = await runCatalogKey(coordinator, {
      key: "indicadores_pedagogicos",
      input: { groupBy: ["professor"] },
    });

    assert.deepEqual(result, { status: "denied", dataClass: "teacher-performance" });
    assert.deepEqual(coordinator.calls, []);
  });

  void it("names the existing semesters when asked for one that does not exist", async () => {
    const result = await runCatalogKey(session("ADMIN"), {
      key: "indicadores_pedagogicos",
      input: { period: { semester: "1999.1" } },
    });

    assert.deepEqual(result, {
      status: "invalid",
      message: 'semestre "1999.1" não existe; semestres: 2026.2, 2026.1',
    });
  });
});

void describe("receita_mensal", () => {
  void it("defaults to January through the current month and converts cents to reais", async () => {
    const admin = session("ADMIN");
    const result = await runCatalogKey(admin, { key: "receita_mensal" });

    assert.deepEqual(admin.calls, [{ path: "finance.analytics", input: { year: 2026 } }]);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.deepEqual(result.period, { kind: "months", from: "2026-01", to: "2026-12" });
    assert.equal(result.rows.length, 12);
    assert.deepEqual(result.rows[1], {
      mes: "2026-02",
      previsto: 1000.01,
      recebido: 500.5,
      em_aberto: 499.5,
      recebido_pct: 50.05,
    });
  });

  void it("reads every year a period touches and keeps only its months", async () => {
    const admin = session("SYSTEM_ADMIN", "chat");
    const result = await runCatalogKey(admin, {
      key: "receita_mensal",
      input: { period: { from: "2025-11", to: "2026-02" } },
    });

    assert.deepEqual(
      admin.calls.map((call) => call.input?.year),
      [2025, 2026],
    );
    assert.deepEqual(result.status === "ok" && result.rows.map((row) => row.mes), [
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
  });

  void it("refuses COORDINATOR and SECRETARY before reading anything, with no row count", async () => {
    for (const profile of ["COORDINATOR", "SECRETARY"] as const) {
      const restricted = session(profile, "chat");
      const result = await runCatalogKey(restricted, { key: "receita_mensal" });

      assert.deepEqual(Object.keys(result).toSorted(), ["dataClass", "status"]);
      assert.deepEqual(result, { status: "denied", dataClass: "revenue-totals" });
      assert.deepEqual(restricted.calls, []);
    }
  });
});
