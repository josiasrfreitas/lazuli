import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { defineCatalogItem, type Row } from "../../src/catalog/definition.js";
import { runCatalogItem } from "../../src/catalog/run.js";
import { personLevelItem, sessionFor } from "../support/catalog-fixtures.js";

const MONTHS: readonly Row[] = [
  { mes: "2026-01", previsto: 200, recebido: 150 },
  { mes: "2026-02", previsto: 0, recebido: 30 },
  { mes: "2026-03", previsto: 100, recebido: 120 },
];

const derivedItem = defineCatalogItem({
  key: "teste_derivadas",
  title: "Derivadas (teste)",
  description: "Item de teste de colunas derivadas.",
  provenance: { kind: "new-validated", validatedBy: "teste", validatedOn: "2026-12-13" },
  requires: [],
  period: "none",
  dimensions: { mes: { label: "Mês", type: "date" } },
  groupBy: { default: ["mes"], min: 1, max: 1 },
  filters: {},
  measures: {
    previsto: { label: "Previsto", humanDescription: "Previsto no período.", type: "money" },
    recebido: { label: "Recebido", humanDescription: "Recebido no período.", type: "money" },
  },
  derived: {
    recebido_pct: {
      label: "Recebido sobre previsto",
      humanDescription: "Recebido sobre previsto no período.",
      derive: { kind: "ratio", numerator: "recebido", denominator: "previsto" },
    },
    participacao: {
      label: "Parte do recebido",
      humanDescription: "Parte do recebido no período.",
      derive: { kind: "share", of: "recebido" },
    },
    variacao: {
      label: "Variação do recebido",
      humanDescription: "Variação do recebido no período.",
      derive: { kind: "change", of: "recebido" },
    },
  },
  export: {},
  run: () => Promise.resolve({ rows: MONTHS, period: { kind: "none" } }),
});

async function columnsFor(profile: "SECRETARY" | "COORDINATOR"): Promise<string[] | false> {
  const result = await runCatalogItem(sessionFor(profile, { client: "app" }), {
    item: personLevelItem,
  });
  return result.status === "ok" && result.columns.map((column) => column.name);
}

void describe("result rows", () => {
  void it("derives ratio, share of total and change versus the previous row, by hand", async () => {
    const result = await runCatalogItem(sessionFor("ADMIN", { client: "app" }), {
      item: derivedItem,
    });

    assert.equal(result.status, "ok");
    assert.deepEqual(result.status === "ok" && result.rows, [
      {
        mes: "2026-01",
        previsto: 200,
        recebido: 150,
        recebido_pct: 75,
        participacao: 50,
        variacao: null,
      },
      {
        mes: "2026-02",
        previsto: 0,
        recebido: 30,
        recebido_pct: null,
        participacao: 10,
        variacao: -120,
      },
      {
        mes: "2026-03",
        previsto: 100,
        recebido: 120,
        recebido_pct: 120,
        participacao: 40,
        variacao: 90,
      },
    ]);
    assert.deepEqual(
      result.status === "ok" && result.columns.map((column) => `${column.name}:${column.type}`),
      [
        "mes:date",
        "previsto:money",
        "recebido:money",
        "recebido_pct:percent",
        "participacao:percent",
        "variacao:money",
      ],
    );
  });

  void it("computes change in the order asked, then sorts and limits", async () => {
    const result = await runCatalogItem(sessionFor("ADMIN", { client: "app" }), {
      item: derivedItem,
      input: { sort: { column: "recebido", direction: "desc" }, limit: 2 },
    });

    assert.deepEqual(result.status === "ok" && result.rows.map((row) => [row.mes, row.variacao]), [
      ["2026-01", null],
      ["2026-03", -30],
    ]);
    assert.equal(result.status === "ok" && result.model.truncated, true);
  });

  void it("withholds a column the caller may not see, and keeps it for one who may", async () => {
    assert.deepEqual(await columnsFor("SECRETARY"), ["aluno", "turma", "frequencia_pct"]);
    assert.deepEqual(await columnsFor("COORDINATOR"), [
      "aluno",
      "turma",
      "frequencia_pct",
      "valor",
    ]);
  });

  void it("tells the model what to change when a call is malformed", async () => {
    const session = sessionFor("ADMIN", { client: "chat" });
    const results = await Promise.all([
      runCatalogItem(session, { item: derivedItem, input: { groupBy: ["turma"] } }),
      runCatalogItem(session, {
        item: derivedItem,
        input: { period: { from: "2026-01", to: "2026-02" } },
      }),
      // A withheld column cannot be sorted on either.
      runCatalogItem(sessionFor("SECRETARY", { client: "chat" }), {
        item: personLevelItem,
        input: { sort: { column: "valor" } },
      }),
    ]);

    assert.deepEqual(
      results.map((result) => result.status),
      ["invalid", "invalid", "invalid"],
    );
    const [first] = results;
    assert.match(first?.status === "invalid" ? first.message : "", /groupBy\.0/u);
  });
});
