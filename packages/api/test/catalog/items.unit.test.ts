import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { TRPCError } from "@trpc/server";

import { defineCatalogItem } from "../../src/catalog/definition.js";
import { monthlyRevenue } from "../../src/catalog/items/monthly-revenue.js";
import { runCatalogItem, runCatalogKey } from "../../src/catalog/run.js";
import { personLevelItem, sessionFor } from "../support/catalog-fixtures.js";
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

  void it("withholds teacher extrema even when sorting and limiting to one teacher", async () => {
    const result = await runCatalogKey(session("ADMIN", "chat"), {
      key: "indicadores_pedagogicos",
      input: { groupBy: ["professor"], sort: { column: "alunos", direction: "desc" }, limit: 1 },
    });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.rows.length, 1);
    assert.equal(result.model.rows, undefined);
    assert.equal(result.model.rowCount, 2);
    const students = result.model.columns.find((column) => column.name === "alunos");
    assert.equal(students?.mean, 10);
    assert.equal(students?.min, undefined);
    assert.equal(students?.max, undefined);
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
  void it("sends monthly school revenue rows while suppressing short-period summaries", async () => {
    const result = await runCatalogKey(session("ADMIN", "chat"), {
      key: "receita_mensal",
      input: { period: { from: "2026-01", to: "2026-02" } },
    });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.rows.length, 2);
    assert.deepEqual(result.model.rows, result.rows);
    assert.deepEqual(result.model.columns[1], { label: "Previsto", type: "money", nulls: 0 });
  });

  void it("rejects a person column on a school-wide item", () => {
    assert.throws(
      () =>
        defineCatalogItem({
          ...monthlyRevenue,
          population: "school",
          measures: { aluno: { label: "Matrícula", type: "number", identifiesPerson: true } },
        }),
      /school/u,
    );
  });

  void it("rejects a teacher dimension even without a person flag on a school-wide item", () => {
    assert.throws(
      () =>
        defineCatalogItem({
          ...monthlyRevenue,
          population: "school",
          dimensions: {
            ...monthlyRevenue.dimensions,
            professor: { label: "Professor", type: "category" },
          },
        }),
      /school/u,
    );
  });

  void it("rejects a class filter on a school-wide item", () => {
    assert.throws(
      () =>
        defineCatalogItem({
          ...monthlyRevenue,
          population: "school",
          filters: { turma: { label: "Turma" } },
        }),
      /school/u,
    );
  });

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

void describe("catalog failure boundary", () => {
  void it("returns a bare failure for database and nested procedure errors", async () => {
    const error = new Error("private student data");
    for (const failure of [error, new TRPCError({ code: "INTERNAL_SERVER_ERROR", cause: error })]) {
      const result = await runCatalogItem(session("ADMIN", "chat"), {
        item: { ...personLevelItem, run: () => Promise.reject(failure) },
      });
      assert.deepEqual(result, { status: "error" });
    }
  });

  void it("maps a forbidden read to a denial without the procedure message", async () => {
    const result = await runCatalogItem(session("ADMIN", "chat"), {
      item: {
        ...personLevelItem,
        run: () =>
          Promise.reject(
            new TRPCError({
              code: "FORBIDDEN",
              message: "private student data",
            }),
          ),
      },
    });
    assert.deepEqual(result, { status: "denied", dataClass: "procedure" });
  });
});

void it("limits expense rows after shares and keeps suppliers out of the model", async () => {
  const { reads } = recordingReads({
    "finance.expenseCategories": () => [
      { category: "Livros", dueCents: 300, share: 75 },
      { category: "Sem categoria", dueCents: 100, share: 25 },
    ],
    "finance.largestExpenses": () => [
      { category: "Livros", supplier: "Fornecedor Teste", dueCents: 300 },
    ],
    "finance.payablesPosition": () => [{ band: "Em aberto", openCents: 125 }],
  });
  const owner = sessionFor("SYSTEM_ADMIN", { client: "app", reads });
  for (const [key, expected] of [
    ["despesas_por_categoria", { categoria: "Livros", previsto: 3, participacao: 75 }],
    ["maiores_despesas", { categoria: "Livros", fornecedor: "Fornecedor Teste", previsto: 3 }],
    ["posicao_a_pagar", { faixa: "Em aberto", saldo: 1.25 }],
  ] as const) {
    const result = await runCatalogKey(owner, { key, input: { limit: 1 } });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.deepEqual(result.rows, [expected]);
    assert.equal(result.model.rows, undefined);
    assert.ok(!JSON.stringify(result.model).includes("Fornecedor Teste"));
  }
});

function expenseMonths(year: string | number | undefined): object {
  return ["01", "12"].map((number) => ({
    month: `${year}-${number}`,
    dueCents: 105,
    paidCents: 75,
    receivedCents: 300,
  }));
}
void it("projects school totals in reais across the year boundary", async () => {
  const { reads } = recordingReads({
    "finance.expenseMonths": (input) => expenseMonths(input?.year),
    "finance.expenseRevenue": (input) => expenseMonths(input?.year),
  });
  for (const [key, amounts] of [
    ["despesas_mensais", { previsto: 1.05, pago: 0.75 }],
    ["despesas_e_receita", { pago: 0.75, recebido: 3 }],
  ] as const) {
    const result = await runCatalogKey(sessionFor("SYSTEM_ADMIN", { client: "app", reads }), {
      key,
      input: { period: { from: "2025-12", to: "2026-01" } },
    });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.deepEqual(
      result.rows,
      ["2025-12", "2026-01"].map((mes) => ({ mes, ...amounts })),
    );
    assert.deepEqual(result.model.rows, result.rows);
  }
});
