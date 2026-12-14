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

void it("renders month by status as two lines above the same four table rows", () => {
  const host = window.document.createElement("div");
  window.document.body.append(host);
  const root = createRoot(host);
  const item = "recebiveis";
  const period = { kind: "none" } as const;
  const rows = ["2020-01", "2020-03"].flatMap((mes) =>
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
    assert.equal(host.querySelectorAll(".recharts-line-curve").length, 2);
    assert.equal(host.querySelectorAll("tbody tr").length, rows.length);
    assert.match(host.textContent, /Vencida/u);
    assert.match(host.textContent, /A vencer/u);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
