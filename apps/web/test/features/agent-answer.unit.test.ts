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
function assertDiscreteLine(host: HTMLElement): void {
  const path = host.querySelector(selectors.line)?.getAttribute("d") ?? "";
  assert.doesNotMatch(path, /[CQ]/u);
  assert.equal(host.querySelectorAll(".recharts-line-dot").length, 5);
  assert.equal(path.split("M").length, 3);
}

for (const form of Object.keys(examples) as Form[]) {
  void it("renders " + form + " and sorts its accessible table", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      act(() => root.render(createElement(Answer, { form, result: examples[form].result })));
      assert.equal(host.querySelector("section")?.dataset.form, form);
      assert.ok(host.querySelector(selectors[form]));
      if (form === "scatter") {
        const point = host.querySelector<SVGCircleElement>("circle[tabindex]")!;
        act(() => point.focus());
        assert.ok(
          host
            .querySelector("figcaption")
            ?.textContent?.includes(point.getAttribute("aria-label")!),
        );
      }
      if (form === "line") assertDiscreteLine(host);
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

void it("permits stacking only for an explicit additive sum across this series", () => {
  const { dimensions } = examples.grouped.result;
  for (const measure of [
    { name: "value", unit: "money", label: "Ticket médio", aggregation: "average" },
    { name: "value", unit: "money", label: "Mediana", aggregation: "median" },
    { name: "value", unit: "people", label: "Pagadores distintos", aggregation: "distinct" },
    { name: "value", unit: "count", label: "Sem declaração" },
    { name: "value", unit: "ratio", label: "Taxa", aggregation: "sum", additiveAcross: "shift" },
    { name: "value", unit: "money", label: "Total", aggregation: "sum", additiveAcross: "level" },
  ] as const)
    assert.ok(!validForms({ dimensions, measures: [measure] }).includes("stacked"), measure.label);
  assert.ok(validForms(examples.stacked.result).includes("stacked"));
});

void it("uses the displayed cent boundary as the inclusive lower bound", () => {
  const bins = histogram({
    dimensions: examples.histogram.result.dimensions,
    measures: [{ name: "price", label: "Preço", unit: "money" }],
    rows: [0.1, 0.3, 0.3, 0.5].map((price) => ({ price })),
  });
  assert.deepEqual(
    bins.rows.map((row) => row.frequency),
    [1, 3],
  );
  assert.match(String(bins.rows[1]?.category), /^R\$\s*0,30/u);
});

void it("keeps absent categories distinct from literal null on both axes and in the table", () => {
  const result = {
    ...examples.grouped.result,
    rows: [
      { level: null, shift: null, students: 5 },
      { level: "null", shift: null, students: 9 },
      { level: null, shift: "null", students: 7 },
    ],
  };
  const grid = matrix(result);
  assert.deepEqual(grid.rows, [
    { category: "Sem valor", v0: 5, v1: 7 },
    { category: "null", v0: 9 },
  ]);
  assert.deepEqual(
    grid.measures.map((field) => field.label),
    ["Sem valor", "null"],
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    act(() => root.render(createElement(Answer, { form: "grouped", result })));
    assert.match(host.querySelector("details")?.textContent ?? "", /Sem valor/u);
    assert.match(host.querySelector("figcaption")?.textContent ?? "", /Sem valor/u);
  } finally {
    act(() => root.unmount());
  }
});

import { preferredForm, groupAxis, observed } from "../../src/features/agent-answer/presentation";
function comparison(count: number): typeof examples.scatter.result {
  return {
    ...examples.scatter.result,
    rows: Array.from({ length: 32 }, (_unused, index) => ({
      group: String(index),
      students: index,
      lessons: index < count ? index : null,
    })),
  };
}

void it("counts only finite pairs and respects valid suggestions without interpreting prose", () => {
  const request = { question: "Sem dispersão, mostre A e B por turma", suggested: "table" };
  assert.equal(preferredForm(comparison(31), request), "table");
  for (const count of [0, 1, 30, 31]) {
    const data = comparison(count);
    assert.equal(preferredForm(data, { suggested: "scatter" }), count > 30 ? "scatter" : "table");
    assert.equal(
      preferredForm(data, { suggested: "scatter", relationship: true }),
      count >= 2 ? "scatter" : "table",
    );
  }
  assert.equal(preferredForm(comparison(31), { suggested: "pivot" }), "scatter");
});

void it("falls back to a visible table even for explicit scatter with insufficient pairs", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    for (const count of [0, 1]) {
      act(() => root.render(createElement(Answer, { form: "scatter", result: comparison(count) })));
      assert.equal(host.querySelector("section")?.dataset.form, "table");
      assert.equal(host.querySelectorAll("tbody tr").length, 32);
    }
  } finally {
    act(() => root.unmount());
  }
});

void it("numbers tied extremes and shares a marker for coincident points", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const result = {
    ...examples.scatter.result,
    rows: [
      { group: "Alpha", students: 0, lessons: 1 },
      { group: "Beta", students: 0, lessons: 1 },
      { group: "Gamma", students: 0, lessons: 2 },
      { group: "Delta", students: 3, lessons: 3 },
    ],
  };
  try {
    act(() => root.render(createElement(Answer, { form: "scatter", result })));
    assert.deepEqual(
      Array.from(
        host.querySelectorAll(".recharts-scatter-symbol text"),
        (node) => node.textContent,
      ),
      ["1", "2", "3"],
    );
    const labels = host.querySelectorAll(".recharts-scatter-symbol text");
    assert.ok(Number(labels[0]?.getAttribute("dx")) < 0);
    assert.ok(Number(labels[2]?.getAttribute("dx")) > 0);
    assert.deepEqual(
      Array.from(host.querySelectorAll("figcaption li"), (node) => node.textContent),
      ["1 · Alpha, Beta", "2 · Gamma", "3 · Delta"],
    );
  } finally {
    act(() => root.unmount());
  }
});

void it("groups a sparse pivot by its parent in either order and keeps zeros", () => {
  const result = {
    ...examples.pivot.result,
    rows: [
      { level: "A", shift: "X", students: 0 },
      { level: "A", shift: "Y", students: 2 },
      { level: "B", shift: "Z", students: 3 },
      { level: "C", shift: "W", students: null },
    ],
  };
  const source = observed(result);
  assert.equal(source.rows.length, 3);
  assert.equal(preferredForm(source), "pivot");
  assert.equal(groupAxis(source)?.name, "level");
  assert.equal(groupAxis({ ...source, dimensions: source.dimensions.toReversed() })?.name, "level");
});
