import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { QueryClient } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import copyPt from "../../src/i18n/pt.js";
import { CatalogExportAction } from "../../src/components/catalog-export-action.js";
import type { CatalogExportRequest } from "../../src/components/catalog-export-button.js";
import { pageCommands } from "../../src/features/command-palette/catalog.js";
import { rankCommands } from "../../src/features/command-palette/model.js";
import {
  activeStages,
  DemandCard,
  demandDetailHref,
  DemandView,
} from "../../src/features/analytics/cards/demand-card.js";
import { OverdueCard, OverdueView } from "../../src/features/analytics/cards/overdue-card.js";
import { RetentionCard } from "../../src/features/analytics/cards/retention-card.js";
import type { CardPeriod } from "../../src/features/analytics/card-props.js";
import {
  agingExport,
  annualRevenueExport,
  compositionExport,
  coverageExport,
  demandExport,
  indicatorsExport,
  methodsExport,
  monthlyRevenueExport,
  oldestOverdueExport,
  positionExport,
  retentionExport,
} from "../../src/features/analytics/exports.js";
import { parsePreferences } from "../../src/features/analytics/layout.js";
import {
  addressFor,
  memoryStep,
  moduleParams,
  pinnedAddress,
} from "../../src/features/analytics/module-address.js";
import { preferencesFor } from "../../src/features/analytics/use-preferences.js";
import { demoIndicators, demoPeriods } from "../../src/features/pedagogical-analytics/demo.js";
import { IndicatorsView } from "../../src/features/analytics/cards/indicators-card.js";
import { renderWithQueries } from "../support/query-render.js";

/*
 * Parity of the single Analytics page with the views it replaced (review of pull request 387):
 * the spreadsheets each panel sends, the waiting list, the oldest instalments, the address and
 * memory of each module, the demonstration and the downloads held while data is not current.
 */

const source = (path: string): string =>
  readFileSync(fileURLToPath(new URL(`../../src/${path}`, import.meta.url)), "utf8");

const AGE = { groupBy: ["faixa_etaria"] };

void describe("spreadsheets: the requests of the former views, on the panels that show them", () => {
  void it("pedagogical items: current semester implicit, another one by name, charts as before", () => {
    assert.deepEqual(indicatorsExport(null), {
      key: "indicadores_pedagogicos",
      input: AGE,
      title: copyPt.analyticsSemesterIndicators,
      chart: {
        category: "faixa_etaria",
        series: [
          { column: "nota_media", kind: "bar" },
          { column: "saude_media", kind: "bar" },
          { column: "frequencia_pct", kind: "line" },
        ],
      },
    });
    assert.deepEqual(indicatorsExport("2026.1").input, {
      period: { semester: "2026.1" },
      ...AGE,
    });
    assert.deepEqual(coverageExport(null), {
      key: "cobertura_indicadores",
      input: AGE,
      title: copyPt.analyticsIndicatorCoverage,
      chart: null,
    });
    assert.deepEqual(compositionExport(null), {
      key: "composicao_saude",
      input: AGE,
      title: copyPt.analyticsAcademicHealthBreakdown,
      chart: null,
    });
    assert.deepEqual(retentionExport("2026.1"), {
      key: "retencao_semestral",
      input: { period: { semester: "2026.1" }, groupBy: ["escola"] },
      title: copyPt.analyticsRetentionAndRenewals,
      chart: null,
    });
    assert.deepEqual(demandExport(null), {
      key: "demanda_por_estagio",
      input: {},
      title: copyPt.analyticsWaitingListAndPptAdmissions,
      chart: {
        category: "estagio",
        series: [
          { column: "fila_regular", kind: "bar" },
          { column: "entradas_ppt", kind: "bar" },
          { column: "nao_informada", kind: "bar" },
        ],
      },
    });
  });

  void it("financial items: months to the current one, the year as a filter, series and sort", () => {
    assert.deepEqual(monthlyRevenueExport({ year: 2026, today: "2026-05-14" }), {
      key: "receita_mensal",
      input: { period: { from: "2026-01", to: "2026-05" } },
      title: copyPt.analyticsExpectedAndReceivedByMonth,
      chart: {
        category: "mes",
        series: [
          { column: "previsto", kind: "bar" },
          { column: "recebido", kind: "line" },
        ],
      },
    });
    assert.deepEqual(monthlyRevenueExport({ year: 2025, today: "2026-05-14" }).input, {
      period: { from: "2025-01", to: "2025-12" },
    });
    assert.deepEqual(annualRevenueExport(2026), {
      key: "receita_anual",
      input: { filters: { ano: "2026" } },
      title: copyPt.analyticsAnnualChargesAndSettlements,
      chart: null,
    });
    assert.deepEqual(agingExport(), {
      key: "atraso_por_faixa",
      input: {},
      title: copyPt.analyticsOverdueBalanceByDaysPastDue,
      chart: {
        category: "faixa",
        series: [
          { column: "saldo", kind: "bar" },
          { column: "parcelas", kind: "line" },
        ],
      },
    });
    assert.deepEqual(positionExport(), {
      key: "posicao_recebiveis",
      input: {},
      title: copyPt.analyticsReceivablesOverview,
      chart: null,
    });
    assert.deepEqual(methodsExport(2025), {
      key: "meios_pagamento",
      input: { filters: { ano: "2025" }, sort: { column: "recebido", direction: "desc" } },
      title: copyPt.analyticsReceiptsByPaymentMethod,
      chart: { category: "metodo", series: [{ column: "recebido", kind: "bar" }] },
    });
  });

  void it("the panels send these requests, and Caixa keeps its own table export", () => {
    const finance = source("features/finance-analytics/finance-analytics-page.tsx");
    assert.match(finance, /annualRevenueExport\(data\.year\)/u);
    assert.match(finance, /monthlyRevenueExport\(\{ year: data\.year, today \}\)/u);
    assert.match(finance, /<TableExportButton/u);
    const details = source("features/finance-analytics/analytics-details.tsx");
    assert.match(details, /request=\{agingExport\(\)\}/u);
    assert.match(details, /request=\{methodsExport\(data\.year\)\}/u);
    const cards = ["indicators", "composition", "retention", "position"].map((name) =>
      source(`features/analytics/cards/${name}-card.tsx`),
    );
    assert.match(cards[0]!, /coverageExport\(chosen\)/u);
    assert.match(cards[0]!, /indicatorsExport\(chosen\)/u);
    assert.match(cards[1]!, /compositionExport\(chosen\)/u);
    assert.match(cards[2]!, /retentionExport\(chosen\)/u);
    assert.match(cards[3]!, /positionExport\(\)/u);
  });
});

function allow(cache: QueryClient, request: CatalogExportRequest): void {
  cache.setQueryData(
    [
      ["catalog", "exportAccess"],
      { type: "query", input: { key: request.key, input: request.input } },
    ],
    { status: "allowed" },
  );
}

const semester = demoPeriods[0]!;
const named: CardPeriod = { semester, year: 2026, today: "2026-05-14", demo: false };

void describe("waiting list (Espera e PPT)", () => {
  const undefinedOnly = { id: "s1", label: "Foundations", waiting: 0, ppt: 0, unspecified: 7 };

  void it("counts people whose class format is still to be defined", () => {
    assert.deepEqual(activeStages([undefinedOnly]), [undefinedOnly]);
    const html = renderToStaticMarkup(
      <DemandView rows={[undefinedOnly]} semester="2026.1" size="normal" />,
    );
    assert.doesNotMatch(html, /Ninguém na fila/u);
    assert.match(html, /0 na fila · 0 PPT · 7 a definir/u);
  });

  void it("orders stages by everyone waiting and links the rest in the same semester and mode", () => {
    const rows = [
      { id: "a", label: "A", waiting: 2, ppt: 0, unspecified: 0 },
      { id: "b", label: "B", waiting: 0, ppt: 0, unspecified: 5 },
    ];
    assert.deepEqual(
      activeStages(rows).map((row) => row.id),
      ["b", "a"],
    );
    const link = new URL(demandDetailHref({ periodId: "p-1", demo: true }), "http://x");
    assert.equal(link.searchParams.get("secao"), "espera");
    assert.equal(link.searchParams.get("periodo"), "p-1");
    assert.equal(link.searchParams.get("demo"), "1");
  });

  void it("the card's download sends the former view's request for a named semester", () => {
    const cache = new QueryClient();
    cache.setQueryData(
      [["dashboard", "pedagogicalDemand"], { type: "query", input: { periodId: semester.id } }],
      { rows: [{ ...undefinedOnly, reasons: [] }] },
    );
    allow(cache, demandExport(semester.period));
    const html = renderWithQueries(<DemandCard period={named} size="normal" />, cache);
    assert.match(
      html,
      new RegExp(`Baixar planilha — ${copyPt.analyticsWaitingListAndPptAdmissions}`, "u"),
    );
  });
});

void describe("oldest overdue instalments", () => {
  const row = {
    pagador: "Pagador Teste",
    beneficiarios: "Aluno Teste",
    vencimento: "2026-01-10",
    dias_atraso: 120,
    saldo: 250,
  };

  void it("offers the ten oldest, as before, and names how many the file holds", () => {
    assert.deepEqual(oldestOverdueExport(), {
      key: "parcelas_vencidas",
      input: { sort: { column: "dias_atraso", direction: "desc" }, limit: 10 },
      title: copyPt.analyticsOldestOverdueInstallments,
      chart: null,
    });
    const cache = new QueryClient();
    cache.setQueryData(
      [
        ["catalog", "run"],
        {
          type: "query",
          input: {
            key: "parcelas_vencidas",
            input: { sort: { column: "dias_atraso", direction: "desc" }, limit: 5 },
          },
        },
      ],
      { status: "ok", rows: [row], columns: [], rowCount: 1 },
    );
    allow(cache, oldestOverdueExport());
    const html = renderWithQueries(<OverdueCard period={named} size="normal" />, cache);
    assert.match(html, /Baixar as 10 mais antigas — Parcelas vencidas há mais tempo/u);
    assert.doesNotMatch(html, /Baixar todas/u);
  });

  void it("keeps the due date in the row when its column gives way", () => {
    const html = renderToStaticMarkup(<OverdueView rows={[row]} />);
    assert.match(html, /data-column="due-inline"[^>]*>venceu em 10\/01\/2026/u);
  });
});

void describe("Coordenação keeps what it could reach", () => {
  void it("the students-in-arrears panel stays inside the totals of /financeiro", () => {
    const page = source("features/finance-analytics/finance-analytics-page.tsx");
    assert.doesNotMatch(page, /OverdueStudents/u);
    assert.match(source("features/finance-analytics/analytics-details.tsx"), /<OverdueStudents/u);
  });
});

void describe("module address and memory", () => {
  void it("pins the module into the entry being left, so going back returns to it", () => {
    assert.equal(
      pinnedAddress("http://x/analytics", "pedagogico"),
      "http://x/analytics?modulo=pedagogico",
    );
    assert.equal(pinnedAddress("http://x/analytics?modulo=pedagogico", "pedagogico"), null);
  });

  void it("opens a module with its remembered parameters and drops those of the module left", () => {
    const next = new URL(
      addressFor("http://x/analytics?modulo=pedagogico&periodo=p1&secao=espera&demo=1&outro=1", {
        module: "financeiro",
        params: { ano: "2025", secao: "cobranca" },
      }),
    );
    assert.equal(next.searchParams.get("modulo"), "financeiro");
    assert.equal(next.searchParams.get("ano"), "2025");
    assert.equal(next.searchParams.get("secao"), "cobranca");
    assert.equal(next.searchParams.get("periodo"), null);
    assert.equal(next.searchParams.get("demo"), null);
    assert.equal(next.searchParams.get("outro"), "1");
    assert.deepEqual(moduleParams(new URLSearchParams("periodo=p1&demo=1")), { periodo: "p1" });
  });

  void it("brings back the year when Analytics opens from the menu, then remembers changes", () => {
    const base = { module: "financeiro" as const, remembered: "financeiro" as const };
    const arrival = memoryStep({
      ...base,
      href: "http://x/analytics",
      search: new URLSearchParams(""),
      saved: { ano: "2025" },
      first: true,
    });
    assert.equal(arrival.replace, "http://x/analytics?modulo=financeiro&ano=2025");
    const later = memoryStep({
      ...base,
      href: "http://x/analytics?modulo=financeiro&ano=2024",
      search: new URLSearchParams("modulo=financeiro&ano=2024"),
      saved: { ano: "2025" },
      first: false,
    });
    assert.deepEqual(later, { replace: null, remember: { ano: "2024" } });
    const demo = memoryStep({
      ...base,
      href: "http://x/analytics?demo=1",
      search: new URLSearchParams("demo=1"),
      saved: { ano: "2025" },
      first: true,
    });
    assert.deepEqual(demo, { replace: null, remember: null });
    const refused = memoryStep({
      module: "pedagogico",
      remembered: "pedagogico",
      href: "http://x/analytics?modulo=financeiro&ano=2025",
      search: new URLSearchParams("modulo=financeiro&ano=2025"),
      saved: undefined,
      first: true,
    });
    assert.deepEqual(refused, {
      replace: "http://x/analytics?modulo=pedagogico",
      remember: null,
    });
  });

  void it("remembers each module's semester, year and subject, and drops malformed ones", () => {
    const stored = parsePreferences(
      JSON.stringify({
        module: "financeiro",
        layouts: {},
        addresses: { financeiro: { ano: "2025" }, pedagogico: { periodo: 3 }, outro: { ano: "1" } },
      }),
    );
    assert.deepEqual(stored.addresses, { financeiro: { ano: "2025" } });
  });

  void it("returns nothing of the previous person while the next one's preferences are read", () => {
    const loaded = { key: "lazuli.analytics.v2:one", preferences: parsePreferences(null) };
    assert.equal(preferencesFor(loaded, "lazuli.analytics.v2:two"), null);
    assert.equal(preferencesFor(loaded, "lazuli.analytics.v2:one"), loaded.preferences);
  });
});

void describe("indicators card", () => {
  void it("states how many students have a health score, as the coverage view did", () => {
    const { groups } = demoIndicators("age", demoPeriods[0]!);
    const scored = groups.reduce((sum, group) => sum + group.score.covered, 0);
    const html = renderToStaticMarkup(<IndicatorsView groups={groups} semester="2026.2" />);
    assert.match(
      html,
      new RegExp(`${copyPt.analyticsWithAHealthScore}</dt><dd>(<[^>]+>)*${scored}<`, "u"),
    );
  });
});

void describe("demonstration", () => {
  void it("the retention card follows the scenario the module shows", () => {
    const demo: CardPeriod = { semester, year: 2026, today: "2026-05-14", demo: true };
    const reference = renderWithQueries(<RetentionCard period={demo} size="normal" />);
    const rise = renderWithQueries(
      <RetentionCard period={{ ...demo, scenario: "rise" }} size="normal" />,
    );
    assert.notEqual(rise, reference);
  });
});

void describe("downloads wait for current data", () => {
  void it("a panel still showing other data disables its download", () => {
    const html = renderToStaticMarkup(
      <CatalogExportAction download={() => {}} stale state="idle" title="Receita" />,
    );
    assert.match(html, /disabled/u);
    assert.match(
      source("features/finance-analytics/finance-analytics-page.tsx"),
      /stale=\{query\.isPlaceholderData \|\| query\.isError\}/u,
    );
  });

  void it("the route shows a skeleton while the server reads the year", () => {
    assert.match(source("app/(app)/analytics/loading.tsx"), /ModuleLoading/u);
  });
});

void describe("command palette and dictionaries", () => {
  void it("visao geral still finds Financeiro", () => {
    const destination = rankCommands(pageCommands("ADMIN"), {
      query: "visao geral",
      context: { pathname: "/" },
    })[0]?.href;
    assert.equal(destination, "/analytics?modulo=financeiro");
  });

  void it("the cards and the laboratory take their words from the dictionaries", () => {
    assert.doesNotMatch(source("features/analytics/cards/indicators-card.tsx"), />Score</u);
    const lab = source("features/analytics/volume-lab.tsx");
    for (const text of ["Muitos dados", "Dados ausentes", "Carregando e falha", "Nada aqui vem"])
      assert.equal(lab.includes(text), false, text);
    assert.match(
      source("app/(app)/laboratorio/analytics-volume/page.tsx"),
      /copyPt\.analyticsLabTitle/u,
    );
  });
});
