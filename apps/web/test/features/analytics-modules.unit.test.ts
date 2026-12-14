import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { StaffRole } from "@lazuli/auth/roles";

import { inAgeOrder } from "../../src/features/analytics/age-order.js";
import copyPt from "../../src/i18n/pt.js";
import { translate } from "../../src/i18n/english.js";
import {
  ANALYTICS_CARDS,
  analyticsCardsFor,
  type AnalyticsCardMeta,
} from "../../src/features/analytics/card-catalog.js";
import {
  columnSpans,
  moveCard,
  parsePreferences,
  placeCards,
  preferencesKey,
  setSize,
  setVisible,
  storeLayout,
} from "../../src/features/analytics/layout.js";
import {
  LEGACY_ANALYTICS_PAGES,
  analyticsHref,
  legacyAnalyticsHref,
  modulesFor,
  shownModule,
} from "../../src/features/analytics/modules.js";

const ROLES: StaffRole[] = ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"];
const ids = (cards: readonly { card: AnalyticsCardMeta }[]): string[] =>
  cards.map((entry) => entry.card.id);

function cardIds(role: StaffRole, module: "pedagogico" | "financeiro" | "comercial"): string[] {
  return analyticsCardsFor(role, module).map((card) => card.id);
}

function spansOf(sizes: ("normal" | "wide")[]): number[] {
  return [
    ...columnSpans(
      sizes.map((size, index) => ({
        card: { ...ANALYTICS_CARDS[0]!, id: String(index) as never },
        size,
        visible: true,
      })),
    ).values(),
  ];
}

void describe("analytics modules per profile", () => {
  void it("offers each profile the modules whose reads the server grants it", () => {
    const offered = Object.fromEntries(ROLES.map((role) => [role, modulesFor(role)]));
    assert.deepEqual(offered, {
      SYSTEM_ADMIN: ["pedagogico", "financeiro", "comercial"],
      ADMIN: ["pedagogico", "financeiro", "comercial"],
      // Coordination reads one payer's receivables, not school billing: Financeiro, narrowed.
      COORDINATOR: ["pedagogico", "financeiro", "comercial"],
      // The school office holds no financial capability.
      SECRETARY: ["pedagogico", "comercial"],
      // Teachers keep their own analytics under /professor.
      TEACHER: [],
    });
  });

  void it("offers each card only to profiles holding what its procedure requires", () => {
    assert.deepEqual(cardIds("ADMIN", "financeiro"), ["financeiro.posicao", "financeiro.parcelas"]);
    // `finance.receivablesSnapshot` needs revenue-totals; `finance.overdueList` the receivables.
    assert.deepEqual(cardIds("COORDINATOR", "financeiro"), ["financeiro.parcelas"]);
    assert.deepEqual(cardIds("SECRETARY", "financeiro"), []);
    assert.deepEqual(cardIds("TEACHER", "pedagogico"), []);
    for (const role of ["ADMIN", "COORDINATOR", "SECRETARY"] as const) {
      assert.deepEqual(cardIds(role, "pedagogico"), [
        "pedagogico.indicadores",
        "pedagogico.permanencia",
        "pedagogico.espera",
        "pedagogico.composicao",
      ]);
      assert.deepEqual(cardIds(role, "comercial"), []);
    }
  });

  void it("shows the module in the address, else the remembered one, else the first offered", () => {
    const offered = ["pedagogico", "comercial"] as const;
    assert.equal(shownModule({ requested: "comercial", remembered: null, offered }), "comercial");
    // A module the profile may not open is never shown, whatever the address says.
    assert.equal(
      shownModule({ requested: "financeiro", remembered: "comercial", offered }),
      "comercial",
    );
    assert.equal(shownModule({ requested: null, remembered: null, offered }), "pedagogico");
    assert.equal(shownModule({ requested: "x", remembered: null, offered: [] }), null);
  });
});

void describe("former analytics pages", () => {
  void it("redirect to their module keeping the parameters they were opened with", () => {
    assert.equal(
      legacyAnalyticsHref("/pedagogico/analytics", { secao: "espera", demo: "1" }),
      "/analytics?modulo=pedagogico&secao=espera&demo=1",
    );
    assert.equal(legacyAnalyticsHref("/financeiro", {}), "/analytics?modulo=financeiro");
    assert.equal(
      legacyAnalyticsHref("/comercial/analytics", { modulo: "financeiro", ano: ["2025", "2024"] }),
      "/analytics?modulo=comercial&ano=2025&ano=2024",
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

void describe("analytics personalisation", () => {
  const cards = analyticsCardsFor("ADMIN", "pedagogico");

  void it("starts every profile from the default arrangement, never an empty board", () => {
    const placed = placeCards(cards);
    assert.deepEqual(
      placed.filter((entry) => entry.visible).map((entry) => entry.card.id),
      ["pedagogico.indicadores", "pedagogico.permanencia", "pedagogico.espera"],
    );
    for (const role of ["ADMIN", "COORDINATOR", "SECRETARY"] as const)
      for (const module of modulesFor(role)) {
        const own = analyticsCardsFor(role, module);
        if (own.length > 0)
          assert.ok(
            placeCards(own).some((entry) => entry.visible),
            `${role} ${module}`,
          );
      }
  });

  void it("keeps the person's order, drops cards they may no longer see and adds new ones", () => {
    const placed = placeCards(cards, {
      order: ["pedagogico.espera", "financeiro.posicao", "pedagogico.indicadores"],
      hidden: ["pedagogico.indicadores"],
      sizes: { "pedagogico.espera": "wide", "pedagogico.indicadores": "normal" },
    });
    assert.deepEqual(ids(placed), [
      "pedagogico.espera",
      "pedagogico.indicadores",
      "pedagogico.permanencia",
      "pedagogico.composicao",
    ]);
    assert.deepEqual(
      placed.map((entry) => [entry.visible, entry.size]),
      [
        [true, "wide"],
        // A size the card does not offer falls back to its own.
        [false, "wide"],
        [true, "normal"],
        [false, "wide"],
      ],
    );
  });

  void it("moves, hides, shows, resizes and stores", () => {
    let placed = placeCards(cards);
    placed = moveCard(placed, { id: "pedagogico.espera", step: -1 });
    assert.deepEqual(ids(placed).slice(0, 3), [
      "pedagogico.indicadores",
      "pedagogico.espera",
      "pedagogico.permanencia",
    ]);
    assert.deepEqual(
      ids(moveCard(placed, { id: "pedagogico.indicadores", step: -1 })),
      ids(placed),
    );
    placed = setVisible(placed, { id: "pedagogico.composicao", visible: true });
    placed = setVisible(placed, { id: "pedagogico.indicadores", visible: false });
    placed = setSize(placed, { id: "pedagogico.permanencia", size: "wide" });
    assert.deepEqual(storeLayout(placed), {
      order: [
        "pedagogico.espera",
        "pedagogico.permanencia",
        "pedagogico.composicao",
        "pedagogico.indicadores",
      ],
      hidden: ["pedagogico.indicadores"],
      sizes: {
        "pedagogico.espera": "normal",
        "pedagogico.permanencia": "wide",
        "pedagogico.composicao": "wide",
        "pedagogico.indicadores": "wide",
      },
    });
  });

  void it("never leaves half a row empty: a normal card alone on its row takes it whole", () => {
    assert.deepEqual(spansOf(["wide", "normal", "normal"]), [2, 1, 1]);
    assert.deepEqual(spansOf(["normal", "wide", "normal"]), [2, 2, 2]);
    assert.deepEqual(spansOf(["normal", "normal", "normal"]), [1, 1, 2]);
    assert.deepEqual(spansOf(["normal"]), [2]);
  });

  void it("reads what it stored and falls back to the defaults on anything else", () => {
    assert.deepEqual(parsePreferences(null), { module: null, layouts: {}, addresses: {} });
    assert.deepEqual(parsePreferences("{"), { module: null, layouts: {}, addresses: {} });
    assert.deepEqual(
      parsePreferences(
        JSON.stringify({
          module: "comercial",
          layouts: { financeiro: { order: ["a"], hidden: [], sizes: {} }, outro: {} },
        }),
      ),
      {
        module: "comercial",
        layouts: { financeiro: { order: ["a"], hidden: [], sizes: {} } },
        addresses: {},
      },
    );
    assert.equal(parsePreferences(JSON.stringify({ module: "x" })).module, null);
    assert.equal(preferencesKey("p-1"), "lazuli.analytics.v2:p-1");
  });
});

void it("translates every card and the personalisation controls", () => {
  for (const card of ANALYTICS_CARDS) {
    assert.notEqual(translate(card.title), card.title, card.id);
    assert.notEqual(translate(card.description), card.description, card.id);
  }
  assert.equal(translate(copyPt.analyticsCustomize), "Customize");
  assert.equal(translate(copyPt.analyticsRestoreDefault), "Restore default");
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
