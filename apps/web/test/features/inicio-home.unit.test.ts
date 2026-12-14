import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { hasCapabilities, ROLE_CAPABILITIES, type Capability } from "@lazuli/auth/capabilities";
import type { StaffRole } from "@lazuli/auth/roles";

import { offeredViews } from "../../src/features/analytics/views.js";
import {
  axisDomain,
  categoryOrder,
  emptyColumn,
  emptySeries,
  chartShape,
  orderRows,
  rangeRank,
} from "../../src/features/inicio/answer/chart-rules.js";
import type { Block } from "../../src/features/catalog-blocks/spec.js";
import { translate } from "../../src/i18n/english.js";
import { WrappedTick } from "../../src/features/inicio/answer/answer-chart.js";
import { listingFor, type ListingItem } from "../../src/features/inicio/home/listing.js";
import {
  addPin,
  defaultPreferences,
  MAX_PINS,
  moveGroup,
  movePin,
  orderGroups,
  parsePreferences,
  removePin,
  resizePin,
  toggleCollapsed,
  toggleSuggestion,
  viewPinId,
  type HomePreferences,
  type Pin,
} from "../../src/features/inicio/home/preferences.js";
import { shortcutsFor } from "../../src/features/inicio/home/shortcuts.js";
import { canAccess } from "../../src/lib/access.js";
import { pageAccessFor } from "../../src/lib/page-access.js";
import { DENSE_ANSWER_PIN } from "../../src/features/inicio-alternativas/lab-preferences.js";
import {
  groupAllowed,
  scenarioGroups,
} from "../../src/features/inicio-alternativas/scenario-pending.js";
import { denseAnswerResults } from "../../src/features/inicio-alternativas/scenario-results.js";

/*
 * The Início's building blocks (issue #365): which charts each profile starts with, the preference
 * operations, the order and axis of a chart in a chat answer, and the shortcuts each profile gets.
 * Item requirements mirror `packages/api/src/catalog/items` (as the analytics views test does).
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

/** `catalog.list` as each role receives it from the server. */
function serverListing(role: StaffRole): ListingItem[] {
  return Object.entries(ITEM_REQUIRES).map(([key, requires]) => ({
    key,
    requires,
    allowed: hasCapabilities(role, requires),
  }));
}

const ROLES: StaffRole[] = ["ADMIN", "COORDINATOR", "SECRETARY"];

function views(role: StaffRole): string[] {
  return defaultPreferences(role).pins.flatMap((pin) => (pin.kind === "view" ? [pin.view] : []));
}

function view(id: string): Pin {
  return { id: viewPinId(id), kind: "view", view: id, size: "normal" };
}

void describe("default pins per profile", () => {
  for (const role of ROLES) {
    void it(`${role} starts only with charts its listing allows`, () => {
      const offered = new Set(offeredViews(serverListing(role)).map((view) => view.id));
      const pins = defaultPreferences(role).pins;
      assert.ok(pins.length >= 3, "a profile never starts empty");
      for (const pin of pins) {
        assert.equal(pin.kind, "view");
        if (pin.kind === "view") assert.ok(offered.has(pin.view), `${role}: ${pin.view}`);
      }
    });
  }

  void it("Secretaria starts without finance and Coordenação with receivables, not revenue", () => {
    assert.ok(
      !views("SECRETARY").some((view) => ["receita-mensal", "vencido", "parcelas"].includes(view)),
    );
    assert.ok(views("COORDINATOR").includes("parcelas"));
    assert.ok(!views("COORDINATOR").includes("receita-mensal"));
    assert.ok(views("ADMIN").includes("receita-mensal"));
  });

  void it("a SYSTEM_ADMIN's preview offers exactly what the previewed role is listed", () => {
    const admin = serverListing("SYSTEM_ADMIN");
    for (const role of ROLES) {
      assert.deepEqual(
        offeredViews(listingFor(admin, role)).map((view) => view.id),
        offeredViews(serverListing(role)).map((view) => view.id),
        role,
      );
    }
  });
});

void describe("preference operations", () => {
  const base = defaultPreferences("SECRETARY");

  void it("adds once, removes, and stops at the limit", () => {
    const added = addPin(base, view("saude"));
    assert.equal(added.pins.at(-1)?.id, viewPinId("saude"));
    assert.equal(addPin(added, view("saude")).pins.length, added.pins.length);
    assert.equal(removePin(added, viewPinId("saude")).pins.length, base.pins.length);
    let full: HomePreferences = { ...base, pins: [] };
    for (let index = 0; index < MAX_PINS + 2; index += 1) full = addPin(full, view(`v${index}`));
    assert.equal(full.pins.length, MAX_PINS);
  });

  void it("reorders within bounds and toggles the size", () => {
    const first = base.pins[0]?.id ?? "";
    const moved = movePin(base, { id: first, delta: 1 });
    assert.equal(moved.pins[1]?.id, first);
    assert.deepEqual(movePin(base, { id: first, delta: -1 }).pins, base.pins);
    const wide = resizePin(base, { id: base.pins[1]?.id ?? "", size: "wide" });
    assert.equal(wide.pins[1]?.size, "wide");
  });

  void it("orders Pendências by the person's order, then urgency; folded groups last", () => {
    const groups = [
      { id: "contract" as const, urgency: 2 },
      { id: "overdue" as const, urgency: 0 },
      { id: "lessons" as const, urgency: 1 },
    ];
    assert.deepEqual(
      orderGroups(groups, base).map((group) => group.id),
      ["overdue", "lessons", "contract"],
    );
    const chosen = moveGroup(base, {
      shown: ["overdue", "lessons", "contract"],
      id: "contract",
      delta: -2,
    });
    assert.deepEqual(
      orderGroups(groups, chosen).map((group) => group.id),
      ["contract", "overdue", "lessons"],
    );
    const folded = toggleCollapsed(chosen, "contract");
    assert.equal(orderGroups(groups, folded).at(-1)?.id, "contract");
    assert.deepEqual(toggleCollapsed(folded, "contract").pendingCollapsed, []);
  });

  void it("dismisses and restores a suggestion", () => {
    const hidden = toggleSuggestion(base, "receita_mensal");
    assert.deepEqual(hidden.hiddenSuggestions, ["receita_mensal"]);
    assert.deepEqual(toggleSuggestion(hidden, "receita_mensal").hiddenSuggestions, []);
  });

  void it("restores defaults from what is stored, and refuses a damaged or foreign value", () => {
    const stored = JSON.stringify(movePin(base, { id: base.pins[0]?.id ?? "", delta: 1 }));
    assert.deepEqual(
      parsePreferences(stored),
      movePin(base, { id: base.pins[0]?.id ?? "", delta: 1 }),
    );
    assert.equal(parsePreferences(null), null);
    assert.equal(parsePreferences("{"), null);
    assert.equal(parsePreferences(JSON.stringify({ version: 2 })), null);
  });
});

void describe("chart order and axis in a chat answer", () => {
  void it("keeps time and ranges in their natural order", () => {
    assert.equal(categoryOrder(["2026-02", "2026-01"], { bars: true, series: 1 }), "time");
    assert.equal(
      categoryOrder(["18 anos ou mais", "Até 11 anos", "12 a 17 anos"], { bars: true, series: 1 }),
      "range",
    );
    const rows = ["Mais de 90 dias", "31 a 60 dias", "Até 30 dias", "61 a 90 dias"].map(
      (faixa) => ({
        faixa,
        valor: 1,
      }),
    );
    assert.deepEqual(
      orderRows(rows, { category: "faixa", measure: "valor", bars: true, series: 1 }).map(
        (row) => row.faixa,
      ),
      ["Até 30 dias", "31 a 60 dias", "61 a 90 dias", "Mais de 90 dias"],
    );
    assert.ok(
      (rangeRank("Não informado")?.group ?? 0) > (rangeRank("Mais de 90 dias")?.group ?? 0),
    );
  });

  void it("ranks names the catalog sent alphabetically by value; keeps a meaningful order", () => {
    const rows = [
      { estagio: "Adults 1", alunos: 4 },
      { estagio: "Conversation", alunos: 8 },
      { estagio: "Kids 2", alunos: 30 },
      { estagio: "Teens 3", alunos: 12 },
    ];
    assert.equal(
      categoryOrder(
        rows.map((row) => row.estagio),
        { bars: true, series: 1 },
      ),
      "ranked",
    );
    assert.deepEqual(
      orderRows(rows, { category: "estagio", measure: "alunos", bars: true, series: 1 }).map(
        (row) => row.estagio,
      ),
      ["Kids 2", "Teens 3", "Conversation", "Adults 1"],
    );
    assert.equal(
      categoryOrder(["Kids 2", "Adults 1", "Teens 3", "Conversation"], { bars: true, series: 1 }),
      "as-given",
    );
    assert.equal(
      categoryOrder(["Book 10", "Book 2", "Book 1"], { bars: true, series: 1 }),
      "numbered",
    );
  });

  void it("starts bars at zero and zooms lines, inside 0–100 for percentages", () => {
    assert.deepEqual(axisDomain([82, 91, 88], { bars: true, type: "percent" }).min, 0);
    assert.ok(axisDomain([82, 91, 88], { bars: true, type: "percent" }).max <= 100);
    assert.equal(axisDomain([82, 84, 83], { bars: true, type: "number" }).labelBars, true);
    const line = axisDomain([86, 89, 91], { bars: false, type: "percent" });
    assert.ok(line.min > 0 && line.min < 86, `min ${line.min}`);
    assert.ok(line.max > 91 && line.max <= 100, `max ${line.max}`);
    assert.ok(axisDomain([0, 2], { bars: false, type: "number" }).min >= 0);
  });

  void it("lays many or long nominal labels horizontally and thins dense time ticks", () => {
    const stages = Array.from({ length: 20 }, (_slot, index) => `Estágio ${index + 1}`);
    assert.equal(
      chartShape({ labels: stages, bars: true, time: false, base: 232 }).horizontal,
      true,
    );
    const months = Array.from({ length: 24 }, (_slot, index) => `m${index}`);
    const shape = chartShape({ labels: months, bars: true, time: true, base: 232 });
    assert.equal(shape.horizontal, false);
    assert.ok(shape.tickEvery >= 2);
  });

  void it("keeps a chart with a line upright and gives each series room on a sideways row", () => {
    const stages = Array.from({ length: 20 }, (_slot, index) => `Estágio ${index + 1}`);
    assert.equal(
      chartShape({ labels: stages, bars: true, time: false, base: 232, lines: true }).horizontal,
      false,
    );
    const one = chartShape({ labels: stages, bars: true, time: false, base: 232 });
    const three = chartShape({ labels: stages, bars: true, time: false, base: 232, series: 3 });
    assert.ok(three.height > one.height);
    const bands = ["Até 11 anos", "12 a 17 anos", "18 anos ou mais", "Idade não informada"];
    assert.equal(
      chartShape({ labels: bands, bars: true, time: false, base: 232 }).horizontal,
      false,
    );
  });
});

void describe("shortcuts and scenario Pendências per profile", () => {
  for (const role of ROLES) {
    void it(`${role} gets only shortcuts to pages it may open`, () => {
      const shortcuts = shortcutsFor(role);
      assert.ok(shortcuts.length >= 4);
      for (const shortcut of shortcuts) {
        const access = pageAccessFor(shortcut.href);
        assert.ok(access && canAccess(role, access), `${role}: ${shortcut.href}`);
      }
    });
  }

  void it("Secretaria gets no receivables shortcut nor financial Pendências", () => {
    assert.ok(!shortcutsFor("SECRETARY").some((shortcut) => shortcut.href === "/recebiveis"));
    for (const kind of ["normal", "dense"] as const) {
      const ids = scenarioGroups(kind, "SECRETARY").map((group) => group.meta.id);
      assert.ok(!ids.includes("overdue") && !ids.includes("contract"), ids.join(","));
    }
  });

  void it("scenario groups follow the same capability rule as the server", () => {
    for (const role of ROLES) {
      const capabilities = new Set(ROLE_CAPABILITIES[role]);
      assert.equal(groupAllowed(role, "overdue"), capabilities.has("revenue-totals"));
      assert.equal(groupAllowed(role, "contract"), capabilities.has("contracts-receivables"));
    }
    assert.deepEqual(scenarioGroups("sparse", "ADMIN"), []);
  });
});

void describe("what an answer drops as missing", () => {
  void it("a chart drops a series with no number; a table keeps a text column", () => {
    const rows = [
      { turma: "A", docente: "Maria (cenário)", nota: null },
      { turma: "B", docente: "João (cenário)", nota: null },
    ];
    assert.equal(emptySeries(rows, "nota"), true);
    assert.equal(emptyColumn(rows, "nota"), true);
    assert.equal(emptyColumn(rows, "docente"), false);
  });
});

void describe("a category label under a chart", () => {
  void it("stays one text inside its band, so the English catalog can translate it whole", () => {
    const markup = renderToStaticMarkup(
      createElement(
        "svg",
        null,
        createElement(WrappedTick, {
          // recharts names a tick's position `x` and `y`.
          ...Object.fromEntries([
            ["x", 300],
            ["y", 200],
          ]),
          width: 600,
          visibleTicksCount: 4,
          payload: { value: "18 anos ou mais" },
        }),
      ),
    );
    assert.match(markup, />18 anos ou mais</u);
    assert.doesNotMatch(markup, /<tspan/u);
    assert.match(markup, /width="146"/u);
    // Whole, the label translates; split in two lines, "ou mais" would stay in Portuguese.
    assert.equal(translate("18 anos ou mais"), "18 years or more");
    assert.equal(translate("ou mais"), "ou mais");
  });
});

function blockNames(block: Block): string[] {
  if (block.type === "text") return [];
  if (block.type !== "chart") return [block.result];
  return [block.result, block.category, ...block.series.map((series) => series.column)];
}

void describe("dense scenario pinned answer", () => {
  void it("finds every result and column its blocks use", () => {
    const blocks = DENSE_ANSWER_PIN.kind === "answer" ? DENSE_ANSWER_PIN.blocks : [];
    const used = blocks.flatMap((block) => blockNames(block));
    const available = new Set(
      Object.entries(denseAnswerResults()).flatMap(([id, result]) =>
        result.status === "ok" && result.rows.length > 0
          ? [id, ...result.columns.map((column) => column.name)]
          : [],
      ),
    );
    assert.deepEqual(
      used.filter((name) => !available.has(name)),
      [],
    );
    assert.deepEqual(used, ["1", "1", "mes", "aulas", "frequencia_pct"]);
  });
});
