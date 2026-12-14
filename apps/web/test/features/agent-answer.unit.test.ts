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
const { Answer } = await import("../../src/features/agent-answer/answer.js");
import { examples } from "../../src/features/agent-answer/examples";
import { formatMeasure, validForms, type Form } from "../../src/features/agent-answer/contract";
import { matrix, histogram } from "../../src/features/agent-answer/matrix";

const { periodTicks } = await import("../../src/features/catalog-blocks/block-chart.js");
void it("spaces period labels evenly while retaining the endpoints", () => {
  const labels = ["jan", "fev", "mar", "abr", "mai", "jun"];
  assert.deepEqual(periodTicks(labels, 232), labels);
  assert.deepEqual(periodTicks(labels, 140), ["jan", "abr", "jun"]);
  assert.deepEqual(periodTicks([...labels, "jul"], 140), ["jan", "mar", "mai", "jul"]);
  assert.deepEqual(periodTicks(labels, 30), ["jan", "jun"]);
});
void it("orders compatible forms and limits panels and non-additive stacks", () => {
  assert.deepEqual(validForms(examples.grouped.result), [
    "grouped",
    "stacked",
    "multiples",
    "pivot",
    "table",
  ]);
  assert.deepEqual(validForms(examples.line.result), ["line", "table"]);
  assert.deepEqual(validForms({ dimensions: [], measures: [] }), ["table"]);
  assert.ok(!validForms(examples.cohort.result).includes("stacked"));
  const { dimensions, measures } = examples.multiples.result;
  for (const cardinality of [12, 13])
    assert.equal(
      validForms({
        dimensions: [dimensions[0]!, { ...dimensions[1]!, cardinality }],
        measures,
      }).includes("multiples"),
      cardinality === 12,
    );
});
void it("formats reais, ratios, counts, lessons and people in pt-BR", () => {
  assert.match(formatMeasure(48500, "money"), /R\$\s*48,5\s*mil/u);
  assert.equal(formatMeasure(0.125, "ratio"), "12,5%");
  assert.equal(formatMeasure(1, "people"), "1 pessoa");
  assert.equal(formatMeasure(2, "lessons"), "2 aulas");
  assert.equal(formatMeasure(0, "count"), "0");
  assert.equal(formatMeasure(null, "count"), "—");
});
void it("retains missing periods and counts every sample once", () => {
  assert.deepEqual(matrix(examples.line.result).rows[2], { category: "2026-03" });
  assert.equal(
    histogram(examples.histogram.result).rows.reduce(
      (total, row) => total + Number(row.frequency),
      0,
    ),
    9,
  );
});
const selectors: Record<Form, string> = {
  number: "strong",
  line: ".recharts-line-curve",
  bars: ".recharts-bar",
  grouped: ".recharts-bar",
  stacked: ".recharts-bar",
  multiples: "figure",
  pivot: "table",
  table: "table",
  funnel: "ol li",
  scatter: ".recharts-scatter-symbol",
  histogram: ".recharts-bar",
  cohort: "td svg",
};
for (const form of Object.keys(examples) as Form[]) {
  void it("renders " + form + " and sorts its accessible table", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      act(() => root.render(createElement(Answer, { form, result: examples[form].result })));
      assert.equal(host.querySelector("section")?.dataset.form, form);
      assert.ok(host.querySelector(selectors[form]));
      if (form === "line") {
        assert.doesNotMatch(host.querySelector(selectors.line)?.getAttribute("d") ?? "", /[CQ]/u);
        assert.equal(host.querySelectorAll(".recharts-line-dot").length, 5);
        assert.equal(host.querySelector(selectors.line)?.getAttribute("d")?.split("M").length, 3);
      }
      if (form === "multiples") assert.equal(host.querySelectorAll("figure").length, 2);
      const table = form === "pivot" || form === "table" ? host : host.querySelector("details")!;
      const button = table.querySelector("th button")!;
      act(() => (button as HTMLButtonElement).click());
      assert.equal(table.querySelector("th")?.getAttribute("aria-sort"), "ascending");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
}
