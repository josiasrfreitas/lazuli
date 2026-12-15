import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { StaffRole } from "@lazuli/auth/roles";

import { inAgeOrder } from "../../src/features/analytics/age-order.js";
import { translate } from "../../src/i18n/english.js";
import { ANALYTICS_CARDS, analyticsCardsFor } from "../../src/features/analytics/card-catalog.js";
import { parsePreferences, preferencesKey } from "../../src/features/analytics/preferences.js";
import {
  ANALYTICS_MODULES,
  LEGACY_ANALYTICS_PAGES,
  analyticsHref,
  legacyAnalyticsHref,
  modulesFor,
  requestedModule,
  shownModule,
} from "../../src/features/analytics/modules.js";

const ROLES: StaffRole[] = ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"];
const PEOPLE = ["alunos", "turmas", "captacao", "aula"];

void describe("analytics sections per profile", () => {
  void it("puts Dinheiro first for who reads the school's totals, and leaves it out for others", () => {
    const offered = Object.fromEntries(ROLES.map((role) => [role, modulesFor(role)]));
    assert.deepEqual(offered, {
      SYSTEM_ADMIN: ["financeiro", ...PEOPLE],
      ADMIN: ["financeiro", ...PEOPLE],
      // Every block of Dinheiro is a total of the school, which coordination may not read.
      COORDINATOR: PEOPLE,
      // The school office holds no financial capability.
      SECRETARY: PEOPLE,
      // Teachers keep their own analytics under /professor.
      TEACHER: [],
    });
  });

  void it("offers a card to pin only to profiles holding what its procedure requires", () => {
    const cards = (role: StaffRole): string[] =>
      ANALYTICS_MODULES.flatMap((module) => analyticsCardsFor(role, module).map((card) => card.id));
    const people = [
      "pedagogico.permanencia",
      "pedagogico.espera",
      "pedagogico.indicadores",
      "pedagogico.composicao",
    ];
    assert.deepEqual(cards("ADMIN"), ["financeiro.posicao", "financeiro.parcelas", ...people]);
    // `finance.receivablesSnapshot` needs revenue-totals; `finance.overdueList` the receivables.
    assert.deepEqual(cards("COORDINATOR"), ["financeiro.parcelas", ...people]);
    assert.deepEqual(cards("SECRETARY"), people);
    assert.deepEqual(cards("TEACHER"), []);
  });

  void it("shows the section in the address, else the remembered one, else the first offered", () => {
    const offered = ["alunos", "captacao"] as const;
    assert.equal(shownModule({ requested: "captacao", remembered: null, offered }), "captacao");
    // A section the profile may not open is never shown, whatever the address says.
    assert.equal(
      shownModule({ requested: "financeiro", remembered: "captacao", offered }),
      "captacao",
    );
    assert.equal(shownModule({ requested: null, remembered: null, offered }), "alunos");
    assert.equal(shownModule({ requested: "x", remembered: null, offered: [] }), null);
  });
});

void describe("former analytics addresses", () => {
  void it("open the section that took the place of each module and subject", () => {
    const opened = (query: string): string | null => requestedModule(new URLSearchParams(query));
    assert.equal(opened("modulo=pedagogico&secao=espera&periodo=p1"), "turmas");
    assert.equal(opened("modulo=pedagogico&secao=permanencia"), "alunos");
    assert.equal(opened("modulo=pedagogico"), "aula");
    assert.equal(opened("modulo=comercial&secao=fechamentos"), "captacao");
    assert.equal(opened("modulo=financeiro&secao=cobranca"), "financeiro");
    assert.equal(opened(""), null);
  });

  void it("redirect the former pages to the same sections", () => {
    assert.equal(
      legacyAnalyticsHref("/pedagogico/analytics", { secao: "espera", demo: "1" }),
      "/analytics?modulo=turmas",
    );
    assert.equal(legacyAnalyticsHref("/financeiro", {}), "/analytics?modulo=financeiro");
    assert.equal(
      legacyAnalyticsHref("/comercial/analytics", { ano: ["2025", "2024"] }),
      "/analytics?modulo=captacao",
    );
    assert.equal(analyticsHref("financeiro"), "/analytics?modulo=financeiro");
  });

  void it("redirect from each former route to its own module", () => {
    const app = new URL("../../src/app/(app)/", import.meta.url);
    for (const page of Object.keys(LEGACY_ANALYTICS_PAGES)) {
      const source = readFileSync(fileURLToPath(new URL(`.${page}/page.tsx`, app)), "utf8");
      assert.match(source, new RegExp(`legacyRedirectPage\\("${page}"`), page);
    }
  });
});

void describe("what the page remembers", () => {
  void it("reads what it stored and falls back to the defaults on anything else", () => {
    const defaults = { module: null, addresses: {} };
    assert.deepEqual(parsePreferences(null), defaults);
    assert.deepEqual(parsePreferences("{"), defaults);
    // A module of the former page, with its board of cards, opens the first section.
    assert.deepEqual(
      parsePreferences(JSON.stringify({ module: "pedagogico", layouts: { financeiro: {} } })),
      defaults,
    );
    assert.deepEqual(parsePreferences(JSON.stringify({ module: "captacao" })), {
      ...defaults,
      module: "captacao",
    });
    assert.equal(preferencesKey("p-1"), "lazuli.analytics.v2:p-1");
  });
});

void it("translates every card", () => {
  for (const card of ANALYTICS_CARDS) {
    assert.notEqual(translate(card.title), card.title, card.id);
    assert.notEqual(translate(card.description), card.description, card.id);
  }
});

void describe("age bands as a category", () => {
  void it("read in natural order, whatever order the server sends, with the unknown age last", () => {
    const sent = ["12 a 17 anos", "18 anos ou mais", "Até 11 anos", "Idade não informada"];
    const ordered = inAgeOrder(sent.map((label) => ({ label }))).map((group) => group.label);
    assert.deepEqual(ordered, [
      "Até 11 anos",
      "12 a 17 anos",
      "18 anos ou mais",
      "Idade não informada",
    ]);
    const unknownFirst = inAgeOrder([{ label: "Idade não informada" }, { label: "Até 11 anos" }]);
    assert.deepEqual(
      unknownFirst.map((group) => group.label),
      ["Até 11 anos", "Idade não informada"],
    );
  });
});
