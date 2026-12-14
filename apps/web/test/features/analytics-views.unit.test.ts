import { createElement } from "react";
import { QueryClient } from "@tanstack/react-query";
import { renderWithQueries } from "../support/query-render.js";
import {
  SpreadsheetActionSeam,
  spreadsheetRequest,
} from "../../src/features/analytics/spreadsheet-seam.js";
import type { ViewResults } from "../../src/features/analytics/use-view-results.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { translate } from "../../src/i18n/english.js";

import { hasCapabilities, isAdministrativeRole, type Capability } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";

import {
  parsePreferences,
  preferencesKey,
  readInput,
  shownModule,
  shownSemester,
  yearOptions,
} from "../../src/features/analytics/period.js";
import { presentRows } from "../../src/features/analytics/present.js";
import { allEmpty, type CatalogResult, type Row } from "../../src/features/catalog-blocks/spec.js";
import {
  followsPeriod,
  offeredModules,
  offeredViews,
  TRUSTED_ITEMS,
  VIEWS,
  type AnalyticsView,
  type ListedItem,
} from "../../src/features/analytics/views.js";

/*
 * The catalog decides who runs what; these listings reproduce what `catalog.list` answers today for
 * each profile through the `app` client (item requirements in `packages/api/src/catalog/items`).
 * Pending items are listed to everyone and allowed only to SYSTEM_ADMIN.
 */
const ITEM_REQUIRES: Record<string, readonly Capability[]> = {
  indicadores_pedagogicos: [],
  receita_mensal: ["revenue-totals"],
  demanda_por_estagio: [],
  frequencia_turma: [],
  frequencia_semanal: [],
  composicao_saude: [],
  cobertura_indicadores: [],
  retencao_semestral: [],
  receita_anual: ["revenue-totals"],
  meios_pagamento: ["revenue-totals"],
  saldo_vencido: ["revenue-totals"],
  atraso_por_faixa: ["revenue-totals"],
  parcelas_vencidas: ["contracts-receivables"],
  posicao_recebiveis: ["revenue-totals"],
};
const PENDING = ["conversao_leads", "matriculas_leads", "contratos_fechados", "alunos_por_idade"];

function listingFor(role: StaffRole): ListedItem[] {
  return [
    ...Object.entries(ITEM_REQUIRES).map(([key, requires]) => ({
      key,
      // A teacher is refused every item (`administrative`).
      allowed: isAdministrativeRole(role) && hasCapabilities(role, requires),
    })),
    ...PENDING.map((key) => ({ key, allowed: role === "SYSTEM_ADMIN" })),
  ];
}

function viewIds(role: StaffRole, module: string): string[] {
  return offeredViews(listingFor(role))
    .filter((view) => view.module === module)
    .map((view) => view.id);
}

const PEDAGOGICAL = ["indicadores", "demanda", "retencao", "cobertura", "saude"];
const FINANCIAL = ["receita-mensal", "ano", "vencido", "posicao", "meios", "parcelas"];
const TODAY = "2026-12-14";

void describe("Analytics views per profile", () => {
  void it("reads only the items the owner trusted, never one pending validation", () => {
    const trusted = new Set<string>(TRUSTED_ITEMS);
    for (const view of VIEWS)
      for (const read of Object.values(view.reads)) assert.ok(trusted.has(read.key), view.id);
    for (const role of ["SYSTEM_ADMIN", "ADMIN"] as const)
      assert.deepEqual(offeredModules(offeredViews(listingFor(role))), [
        "pedagogico",
        "financeiro",
      ]);
  });

  void it("gives Administração every view of both modules", () => {
    for (const role of ["SYSTEM_ADMIN", "ADMIN"] as const) {
      assert.deepEqual(viewIds(role, "pedagogico"), PEDAGOGICAL);
      assert.deepEqual(viewIds(role, "financeiro"), FINANCIAL);
    }
  });

  void it("gives Coordenação the pedagogical views and only the overdue instalments list", () => {
    assert.deepEqual(viewIds("COORDINATOR", "pedagogico"), PEDAGOGICAL);
    assert.deepEqual(viewIds("COORDINATOR", "financeiro"), ["parcelas"]);
  });

  void it("gives Secretaria only Pedagógico, with no financial module at all", () => {
    const views = offeredViews(listingFor("SECRETARY"));
    assert.deepEqual(offeredModules(views), ["pedagogico"]);
    assert.deepEqual(viewIds("SECRETARY", "pedagogico"), PEDAGOGICAL);
  });

  void it("offers nothing when the listing allows nothing, and no module without a view", () => {
    const none = listingFor("TEACHER");
    assert.deepEqual(offeredViews(none), []);
    assert.deepEqual(offeredModules([]), []);
  });

  void it("hides a view when one of its items is refused, even if the other is allowed", () => {
    const listing = listingFor("ADMIN").map((item) =>
      item.key === "atraso_por_faixa" ? { ...item, allowed: false } : item,
    );
    assert.equal(
      offeredViews(listing).some((view) => view.id === "vencido"),
      false,
    );
  });
});

function byId(id: string): AnalyticsView {
  return VIEWS.find((view) => view.id === id)!;
}

void describe("Analytics period", () => {
  void it("sends a semester, a month range, a year filter or nothing, by read", () => {
    const period = { semester: "2026.1", year: 2025 };
    assert.deepEqual(readInput(byId("indicadores").reads.indicadores!, { period, today: TODAY }), {
      period: { semester: "2026.1" },
      groupBy: ["faixa_etaria"],
    });
    assert.deepEqual(readInput(byId("receita-mensal").reads.receita!, { period, today: TODAY }), {
      period: { from: "2025-01", to: "2025-12" },
    });
    assert.deepEqual(readInput(byId("meios").reads.meios!, { period, today: TODAY }), {
      filters: { ano: "2025" },
      sort: { column: "recebido", direction: "desc" },
    });
    assert.deepEqual(readInput(byId("vencido").reads.saldo!, { period, today: TODAY }), {});
  });

  void it("stops the current year at the current month and leaves the current semester implicit", () => {
    const period = { semester: null, year: 2026 };
    assert.deepEqual(readInput(byId("receita-mensal").reads.receita!, { period, today: TODAY }), {
      period: { from: "2026-01", to: "2026-12" },
    });
    assert.deepEqual(
      readInput(byId("receita-mensal").reads.receita!, { period, today: "2026-03-02" }),
      { period: { from: "2026-01", to: "2026-03" } },
    );
    assert.deepEqual(readInput(byId("demanda").reads.demanda!, { period, today: TODAY }), {});
    assert.equal(followsPeriod(byId("parcelas")), false);
    assert.equal(followsPeriod(byId("vencido")), false);
    assert.equal(followsPeriod(byId("ano")), true);
  });

  void it("offers the current year and five before it", () => {
    assert.deepEqual(yearOptions(TODAY), [2026, 2025, 2024, 2023, 2022, 2021]);
  });
});

void describe("Analytics preferences", () => {
  void it("remembers module, semester and year per person and rejects anything malformed", () => {
    assert.equal(preferencesKey("u-1"), "lazuli.analytics.v1:u-1");
    assert.deepEqual(
      parsePreferences(JSON.stringify({ module: "financeiro", semester: "2026.1", year: 2025 })),
      { module: "financeiro", semester: "2026.1", year: 2025 },
    );
    assert.deepEqual(parsePreferences(JSON.stringify({ module: "comercial", year: 2026 })), {
      module: null,
      semester: null,
      year: 2026,
    });
    for (const raw of [null, "", "{", "[]", JSON.stringify({ year: 1999 }), '{"year":"2026"}'])
      assert.equal(parsePreferences(raw), null, String(raw));
  });

  void it("falls back to the first offered module and the current semester", () => {
    assert.equal(shownModule("financeiro", ["pedagogico"]), "pedagogico");
    assert.equal(shownModule("financeiro", ["pedagogico", "financeiro"]), "financeiro");
    assert.equal(shownModule(null, []), null);
    assert.equal(shownSemester("2025.2", ["2026.2", "2026.1"]), "2026.2");
    assert.equal(shownSemester("2026.1", ["2026.2", "2026.1"]), "2026.1");
    assert.equal(shownSemester(null, []), null);
  });
});

void describe("Analytics row presentation", () => {
  void it("names health components and orders age bands without touching the numbers", () => {
    const read = VIEWS.find((view) => view.id === "saude")!.reads.saude!;
    const rows = presentRows(read, [
      { faixa_etaria: "18 anos ou mais", componente: "grades", valor: 74.4, peso: 30 },
      { faixa_etaria: "Até 11 anos", componente: "attendance", valor: 89.3, peso: 35 },
      { faixa_etaria: "Idade não informada", componente: "novo", valor: 50, peso: 5 },
    ]);
    assert.deepEqual(rows, [
      { faixa_etaria: "Até 11 anos", componente: "Frequência", valor: 89.3, peso: 35 },
      { faixa_etaria: "18 anos ou mais", componente: "Notas", valor: 74.4, peso: 30 },
      { faixa_etaria: "Idade não informada", componente: "novo", valor: 50, peso: 5 },
    ]);
  });
});

function ok(rows: Row[]): CatalogResult {
  return {
    status: "ok",
    item: "receita_anual",
    columns: [],
    rows,
    period: { kind: "none" },
    model: {
      item: "receita_anual",
      period: { kind: "none" },
      rowCount: 0,
      truncated: false,
      columns: [],
    },
  };
}

void describe("Empty results", () => {
  void it("treats no rows or rows of zeros as nothing recorded, ignoring identifying numbers", () => {
    assert.equal(allEmpty({ ano: ok([]) }), true);
    assert.equal(allEmpty({ ano: ok([{ ano: 2025, previsto: 0, recebido: 0 }]) }), false);
    assert.equal(
      allEmpty({ ano: ok([{ ano: 2025, previsto: 0, recebido: 0 }]) }, { ano: ["ano"] }),
      true,
    );
    assert.equal(allEmpty({ ano: ok([{ ano: 2025, previsto: 10 }]) }, { ano: ["ano"] }), false);
    assert.equal(
      allEmpty({ ano: ok([]), saldo: { status: "denied", dataClass: "revenue-totals" } }),
      false,
    );
    assert.equal(allEmpty({}), false);
  });
});

void it("translates every fixed view title and caption, including the installment limit", () => {
  for (const view of VIEWS) {
    assert.notEqual(translate(view.title), view.title);
    assert.notEqual(translate(view.caption), view.caption);
  }
  assert.equal(translate("2026 até hoje"), "2026 to date");
  assert.equal(translate("no semestre 2026.2"), "in semester 2026.2");
});

const selection = { period: { year: 2026, semester: "2026.1" }, today: "2026-05-10" };
function loaded(view: AnalyticsView): Extract<ViewResults, { state: "ready" }> {
  const results = Object.fromEntries(
    Object.keys(view.reads).map((id) => [id, ok([{ saldo: 12 }])]),
  );
  return { state: "ready", results, stale: false, fetching: false, retry: () => assert.fail() };
}

// Mirror the app decisions in catalog-access.unit.test.ts. For parcelas_vencidas,
// Coordenação can read the rows but lacks revenue-totals for the spreadsheet.
function financeActions(role: StaffRole): string[] {
  return offeredViews(listingFor(role))
    .filter((view) => view.module === "financeiro")
    .flatMap((view) => {
      const cache = new QueryClient();
      for (const read of Object.values(view.reads)) {
        const input = { key: read.key, input: readInput(read, selection) };
        cache.setQueryData(
          [["catalog", "exportAccess"], { type: "query", input }],
          hasCapabilities(role, ["revenue-totals"])
            ? { status: "allowed" }
            : { status: "denied", dataClass: "revenue-totals" },
        );
      }
      const html = renderWithQueries(
        createElement(SpreadsheetActionSeam, { view, ...selection, data: loaded(view) }),
        cache,
      );
      if (view.id === "vencido") assert.match(html, /Baixar faixas/u);
      return html.includes("<button") ? [view.id] : [];
    });
}
void describe("Analytics spreadsheet actions", () => {
  void it("offers ADMIN every financial export and hides COORDINATOR's readable overdue list action and SECRETARY's financial module", () => {
    assert.deepEqual(financeActions("ADMIN"), FINANCIAL);
    assert.deepEqual(viewIds("COORDINATOR", "financeiro"), ["parcelas"]);
    assert.deepEqual(financeActions("COORDINATOR"), []);
    assert.deepEqual(financeActions("SECRETARY"), []);
  });
  void it("sends the current month range and the card's ordered chart marks without rows", () => {
    const view = byId("receita-mensal");
    assert.deepEqual(spreadsheetRequest({ view, ...selection, data: loaded(view) }), {
      key: "receita_mensal",
      input: { period: { from: "2026-01", to: "2026-05" } },
      title: view.title,
      chart: {
        category: "mes",
        series: [
          { column: "previsto", kind: "bar" },
          { column: "recebido", kind: "line" },
        ],
      },
    });
  });
  void it("exports the aging chart alone and keeps the overdue table's sort and limit", () => {
    const view = byId("vencido");
    const request = spreadsheetRequest({ view, ...selection, data: loaded(view) });
    assert.equal(request?.key, "atraso_por_faixa");
    assert.equal(request?.chart?.category, "faixa");
    const table = byId("parcelas");
    const rows = spreadsheetRequest({ view: table, ...selection, data: loaded(table) });
    assert.equal(rows?.chart, null);
    assert.deepEqual(rows?.input, {
      sort: { column: "dias_atraso", direction: "desc" },
      limit: 10,
    });
  });
  void it("suppresses loading, failed, stale, empty, denied, invalid and error states", () => {
    const view = byId("ano");
    const ready = loaded(view);
    const states: ViewResults[] = [
      { state: "loading" },
      { state: "failed", retry: ready.retry },
      { ...ready, stale: true },
    ];
    const results: CatalogResult[] = [
      ok([]),
      ok([{ ano: 2026, previsto: 0 }]),
      { status: "denied", dataClass: "revenue-totals" },
      { status: "invalid", message: "invalid" },
      { status: "error" },
    ];
    for (const ano of results) states.push({ ...ready, results: { ano } });
    for (const data of states) assert.equal(spreadsheetRequest({ view, ...selection, data }), null);
    assert.ok(spreadsheetRequest({ view, ...selection, data: { ...ready, fetching: true } }));
  });
});
