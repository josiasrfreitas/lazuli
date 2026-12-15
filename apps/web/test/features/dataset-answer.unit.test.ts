import assert from "node:assert/strict";
import { after, it } from "node:test";
import { act, createElement } from "react";
import { JSDOM } from "jsdom";

const { window } = new JSDOM("<body></body>", { pretendToBeVisual: true });
Object.assign(globalThis, {
  window,
  DOMRect: window.DOMRect as typeof DOMRect,
  document: window.document,
  Node: window.Node,
  HTMLElement: window.HTMLElement,
  Element: window.Element,
  getComputedStyle: window.getComputedStyle,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class {
    observe(): void {
      /* The test container never changes size. */
    }
    disconnect(): void {
      /* No listeners. */
    }
  },
});
window.HTMLElement.prototype.getBoundingClientRect = function rect(): DOMRect {
  return this.classList.contains("recharts-responsive-container")
    ? new DOMRect(0, 0, 600, 240)
    : new DOMRect(0, 0, 20, 12);
};
after(() => window.close());
const { createRoot } = await import("react-dom/client");
const { chartRows, DatasetAnswer } =
  await import("../../src/features/chat-elements/dataset-answer.js");

void it("pivots status into series without filling missing month values", () => {
  assert.deepEqual(
    chartRows(
      [
        { mes: "2020-01", situacao: "Paga", saldo: 0 },
        { mes: "2020-01", situacao: "Vencida", saldo: 100 },
        { mes: "2020-03", situacao: "Vencida", saldo: 50 },
      ],
      {
        categories: ["2020-01", "2020-03"],
        groups: ["Paga", "Vencida"],
        axis: "mes",
        series: "situacao",
        measure: "saldo",
      },
    ),
    [
      { category: "2020-01", v0: 0, v1: 100 },
      { category: "2020-03", v1: 50 },
    ],
  );
});

for (const [lastMonth, mark] of [
  ["2020-03", "line"],
  ["2020-04", "bar"],
] as const)
  void it("renders month by status with " + mark + " series and sortable headers", () => {
    const host = window.document.createElement("div");
    window.document.body.append(host);
    const root = createRoot(host);
    const item = "recebiveis";
    const period = { kind: "none" } as const;
    const rows = ["2020-01", "2020-02", lastMonth].flatMap((mes) =>
      ["OVERDUE", "UPCOMING"].map((situacao, index) => ({ mes, situacao, saldo: index + 1 })),
    );
    try {
      act(() =>
        root.render(
          createElement(DatasetAnswer, {
            result: {
              status: "ok",
              item,
              period,
              rows,
              columns: [
                { name: "mes", label: "Mês", type: "date", identifiesPerson: false },
                { name: "situacao", label: "Situação", type: "category", identifiesPerson: false },
                { name: "saldo", label: "Saldo", type: "money", identifiesPerson: false },
              ],
              model: { item, period, columns: [], rowCount: 0, truncated: false },
            },
          }),
        ),
      );
      assert.equal(host.querySelectorAll(".recharts-line-curve").length, mark === "line" ? 2 : 0);
      if (mark === "bar") assert.ok(host.querySelector(".recharts-bar"));
      else {
        for (const path of host.querySelectorAll(".recharts-line-curve")) {
          assert.equal(path.getAttribute("d")?.match(/[A-Z]/gu)?.join(""), "MLL");
        }
        assert.equal(host.querySelectorAll(".recharts-line-dot").length, rows.length);
      }
      const sort = host.querySelector("th button");
      assert.ok(sort instanceof window.HTMLElement);
      act(() => sort.click());
      assert.equal(host.querySelector("th")?.getAttribute("aria-sort"), "ascending");
      assert.match(host.textContent, /R\$/u);
      assert.equal(host.querySelectorAll("tbody tr").length, rows.length);
      assert.match(host.textContent, /Vencida/u);
      assert.match(host.textContent, /A vencer após este mês/u);
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

void it("keeps Sem turma and Várias turmas distinct in the local table", () => {
  const host = window.document.createElement("div");
  const root = createRoot(host);
  const item = "recebiveis";
  const period = { kind: "none" } as const;
  try {
    act(() =>
      root.render(
        createElement(DatasetAnswer, {
          result: {
            status: "ok",
            item,
            period,
            rows: [
              { turma: "Sem turma", previsto: 15 },
              { turma: "Várias turmas", previsto: 80 },
            ],
            columns: [
              {
                name: "turma",
                label: "Turma no vencimento",
                type: "text",
                identifiesPerson: false,
              },
              { name: "previsto", label: "Previsto", type: "money", identifiesPerson: false },
            ],
            model: { item, period, columns: [], rowCount: 0, truncated: false },
          },
        }),
      ),
    );
    assert.deepEqual(
      [...host.querySelectorAll("tbody td:first-child")].map((cell) => cell.textContent),
      ["Sem turma", "Várias turmas"],
    );
  } finally {
    act(() => root.unmount());
  }
});

void it("renders a local dataset and a separate fixed gap in the same conversation", async () => {
  const { CatalogAnswer } = await import("../../src/features/chat-elements/catalog-answer.js");
  const host = window.document.createElement("div");
  const root = createRoot(host);
  const item = "recebiveis";
  const period = { kind: "none" } as const;
  const gap = "Ainda não tenho esse recorte.";
  try {
    const data = createElement(CatalogAnswer, {
      message: {
        id: "one",
        role: "assistant",
        parts: [
          {
            type: "data-catalog",
            id: "1",
            data: {
              title: "Recebíveis",
              result: {
                status: "ok",
                item,
                period,
                rows: [{ saldo: 480 }],
                columns: [
                  { name: "saldo", label: "Saldo", type: "money", identifiesPerson: false },
                ],
                model: { item, period, columns: [], rowCount: 0, truncated: false },
              },
            },
          },
        ],
      },
    });
    const reply = createElement(CatalogAnswer, {
      message: { id: "two", role: "assistant", parts: [{ type: "text", text: gap }] },
    });
    act(() => root.render(createElement("div", null, data, reply)));
    assert.match(host.querySelector("tbody")?.textContent ?? "", /480/u);
    assert.equal(host.querySelector('[role="note"]')?.textContent, gap);
  } finally {
    act(() => root.unmount());
  }
});

const { AnalyticalAnswer } = await import("../../src/features/chat-elements/analytical-answer.js");
const pendingMeasure = {
  name: "pendencia.total",
  label: "Pendências",
  unit: "count",
  description: "Pendências atuais",
} as const;
const period = { kind: "none" } as const;
const pendingResult = {
  status: "ok" as const,
  item: "recebiveis",
  period,
  columns: [],
  model: { item: "recebiveis", period, columns: [], rowCount: 0, truncated: false },
};
void it("shows partial coverage beside the subtotal before opening definitions", () => {
  const host = window.document.createElement("div");
  const root = createRoot(host);
  const analysis = {
    dimensions: [],
    measures: [pendingMeasure],
    formulas: [],
    coverage: {
      unavailable: ["Ocorrências pendentes"],
      restricted: ["Aulas sem registro"],
      filtered: ["Score baixo"],
    },
  };
  try {
    act(() =>
      root.render(
        createElement(AnalyticalAnswer, {
          result: { ...pendingResult, rows: [{ "pendencia.total": 119 }] },
          analysis,
        }),
      ),
    );
    assert.match(host.textContent, /119/u);
    assert.equal(host.querySelector("details[open]"), null);
    const notice = host.querySelector('[role="note"]');
    assert.ok(notice);
    assert.equal(notice.closest("details"), null);
    assert.match(notice.textContent, /Resultado parcial/u);
    assert.match(notice.textContent, /indisponíveis.*Ocorrências pendentes/iu);
    assert.match(notice.textContent, /sem permissão.*Aulas sem registro/iu);
    assert.match(notice.textContent, /filtrados.*Score baixo/iu);
  } finally {
    act(() => root.unmount());
  }
});
void it("preserves both teachers with the same name in the initial pivot", () => {
  const host = window.document.createElement("div");
  const root = createRoot(host);
  const rows = [2, 3].map((count) => ({
    docente_responsavel: "Docente",
    docente_responsavel_id: "private-" + String(count),
    grupo: "Aulas sem registro",
    "pendencia.total": count,
  }));
  try {
    act(() =>
      root.render(
        createElement(AnalyticalAnswer, {
          result: { ...pendingResult, rows },
          analysis: {
            form: "pivot",
            dimensions: [
              { name: "docente_responsavel", label: "Docente", kind: "entity" },
              { name: "grupo", label: "Grupo", kind: "category" },
            ],
            measures: [pendingMeasure],
            formulas: [],
          },
        }),
      ),
    );
    const table = host.querySelector('[data-form="pivot"] table');
    assert.ok(table);
    assert.deepEqual(
      [...table.querySelectorAll("tbody tr")].map((row) =>
        [...row.querySelectorAll("td")].map((cell) => cell.textContent),
      ),
      [
        ["Docente · 1", "2"],
        ["Docente · 2", "3"],
      ],
    );
    assert.doesNotMatch(host.textContent, /private-/u);
  } finally {
    act(() => root.unmount());
  }
});

void it("labels the due cohort and capitalizes the collection rate column", () => {
  const host = window.document.createElement("div");
  const root = createRoot(host);
  try {
    act(() =>
      root.render(
        createElement(AnalyticalAnswer, {
          result: {
            ...pendingResult,
            period: { kind: "months", from: "2026-11", to: "2026-11" },
            rows: [{ turma: "T1", "parcela.taxa_recebimento": 65.09 }],
          },
          analysis: {
            form: "table",
            dimensions: [{ name: "turma", label: "Turma", kind: "category" }],
            measures: [
              {
                name: "parcela.taxa_recebimento",
                label: "Taxa de recebimento",
                unit: "ratio",
                description: "Pago até hoje",
              },
            ],
            formulas: [],
          },
        }),
      ),
    );
    assert.match(
      host.querySelector("h3")?.textContent ?? "",
      /Pago até hoje das parcelas que venceram em nov\/2026/u,
    );
    assert.match(host.querySelector("thead")?.textContent ?? "", /Taxa de recebimento/u);
    assert.match(host.textContent, /65,09%/u);
  } finally {
    act(() => root.unmount());
  }
});

void it("shows both inclusive school dates in the analytical title", () => {
  const host = window.document.createElement("div");
  const root = createRoot(host);
  try {
    act(() =>
      root.render(
        createElement(AnalyticalAnswer, {
          result: {
            ...pendingResult,
            period: {
              kind: "semester",
              name: "Último semestre",
              start: "2026-02-12",
              end: "2026-06-15",
            },
            rows: [{ "parcela.previsto": 100 }],
          },
          analysis: {
            dimensions: [],
            measures: [
              {
                name: "parcela.previsto",
                label: "Previsto",
                unit: "money",
                description: "Previsto",
              },
            ],
            formulas: [],
          },
        }),
      ),
    );
    assert.match(host.textContent, /12\/02\/2026 a 15\/06\/2026/u);
  } finally {
    act(() => root.unmount());
  }
});

void it("states the exact due status and months even without rows", () => {
  const host = window.document.createElement("div");
  const root = createRoot(host);
  try {
    act(() =>
      root.render(
        createElement(AnalyticalAnswer, {
          result: {
            ...pendingResult,
            period: { kind: "months", from: "2026-10", to: "2026-11" },
            rows: [],
          },
          analysis: {
            dimensions: [],
            measures: [
              {
                name: "parcela.saldo",
                label: "Saldo",
                unit: "money",
                description: "Saldo a vencer",
              },
            ],
            formulas: [],
            cuts: ["UPCOMING"],
          },
        }),
      ),
    );
    assert.match(host.querySelector("h3")?.textContent ?? "", /out.*nov.*A vencer após este mês/iu);
  } finally {
    act(() => root.unmount());
  }
});

void it("keeps the maturity note on the rate column in a mixed financial answer", () => {
  const host = window.document.createElement("div");
  const root = createRoot(host);
  try {
    act(() =>
      root.render(
        createElement(AnalyticalAnswer, {
          result: {
            ...pendingResult,
            period: { kind: "none" },
            rows: [{ "parcela.previsto": 100, "parcela.taxa_recebimento": 55 }],
          },
          analysis: {
            form: "table",
            dimensions: [],
            formulas: [],
            measures: [
              { name: "parcela.previsto", label: "Previsto", description: "Total", unit: "money" },
              {
                name: "parcela.taxa_recebimento",
                label: "Taxa de recebimento",
                description: "Taxa",
                unit: "ratio",
              },
            ],
          },
        }),
      ),
    );
    const headers = host.querySelectorAll("th");
    assert.doesNotMatch(host.querySelector("h3")?.textContent ?? "", /já vencidas/u);
    assert.match(headers[0]?.textContent ?? "", /inclusive futuros/u);
    assert.match(headers[1]?.textContent ?? "", /já vencidas/u);
  } finally {
    act(() => root.unmount());
  }
});

void it("identifica atraso e posição atual sem incluir vencimentos futuros", () => {
  const host = window.document.createElement("div");
  const root = createRoot(host);
  try {
    act(() =>
      root.render(
        createElement(AnalyticalAnswer, {
          result: { ...pendingResult, period: { kind: "none" }, rows: [{ "parcela.saldo": 100 }] },
          analysis: {
            dimensions: [],
            formulas: [],
            cuts: ["OVERDUE"],
            asOf: "2026-12-15",
            measures: [
              { name: "parcela.saldo", label: "Saldo", description: "Saldo", unit: "money" },
            ],
          },
        }),
      ),
    );
    const title = host.querySelector("h3")?.textContent ?? "";
    assert.match(title, /em atraso/u);
    assert.doesNotMatch(title, /inclusive futuros/u);
    assert.match(title, /15.*12.*2026/u);
  } finally {
    act(() => root.unmount());
  }
});
void it("expõe a fonte do valor como botão acessível sem mudar a frase", async () => {
  const { SourcedText } = await import("../../src/features/chat-elements/sourced-text.js");
  const host = window.document.createElement("div");
  const root = createRoot(host);
  try {
    act(() =>
      root.render(
        createElement(SourcedText, {
          text: "Saldo de R$ 100.",
          sources: [{ start: 9, value: "R$ 100", detail: "Saldo · Escola · Dezembro · Em atraso" }],
        }),
      ),
    );
    assert.equal(host.textContent, "Saldo de R$ 100.");
    assert.equal(host.querySelector("button")?.getAttribute("aria-label"), "Fonte de R$ 100");
  } finally {
    act(() => root.unmount());
  }
});
