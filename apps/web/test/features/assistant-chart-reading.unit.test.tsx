import assert from "node:assert/strict";
import { after, it } from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";

import type { ChartLook } from "../../src/features/inicio/answer/answer-chart.js";
import type { ChartBlock, ResultColumn, Row } from "../../src/features/catalog-blocks/spec.js";

// recharts draws nothing without a size, which jsdom never measures.
const dom = new JSDOM("<body></body>", { pretendToBeVisual: true });
const { window } = dom;
const size = { width: 640, height: 232, top: 0, left: 0, right: 640, bottom: 232 };
window.HTMLElement.prototype.getBoundingClientRect = () =>
  ({ ...size, toJSON: () => size }) as DOMRect;
class Observer {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
Object.assign(window, {
  matchMedia: () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }),
});
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  SVGElement: window.SVGElement,
  ResizeObserver: Observer,
  matchMedia: window.matchMedia,
  getComputedStyle: window.getComputedStyle,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  IS_REACT_ACT_ENVIRONMENT: true,
});
after(() => window.close());
const { createRoot } = await import("react-dom/client");
const { AnswerChart } = await import("../../src/features/inicio/answer/answer-chart.js");

const { HeatChart } = await import("../../src/features/assistant/heat-chart.js");
const { PLAIN } = await import("../../src/features/assistant/chart-style.js");
const { chartModel } = await import("../../src/features/assistant/chart-model.js");

const LOOK: ChartLook = { colors: ["var(--chart-1)"] };
const MONTHS: Row[] = [
  { category: "2026-01", value: 2 },
  { category: "2026-02", value: 3 },
  { category: "2026-03", value: null },
  { category: "2026-04", value: 5 },
  { category: "2026-05", value: 6 },
];
const COLUMNS: ResultColumn[] = [
  { name: "category", label: "Mês", type: "date", identifiesPerson: false },
  { name: "value", label: "Alunos", type: "number", identifiesPerson: false },
];

function draw(
  mark: "bar" | "line",
  look: ChartLook | undefined,
): { host: HTMLElement; close: () => void } {
  const block: ChartBlock = {
    type: "chart",
    result: "r1",
    title: "Alunos",
    layout: "grouped",
    category: "category",
    series: [{ column: "value", label: "Alunos", mark }],
  };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<AnswerChart block={block} columns={COLUMNS} look={look} rows={MONTHS} />));
  return {
    host,
    close: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

async function press(target: Element, key: string): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

void it("says each point once as the arrows move over the chart", async () => {
  const { host, close } = draw("bar", LOOK);
  const region = host.querySelector("[role=status]");
  assert.ok(region);
  assert.equal(region.textContent, "");
  const chart = host.querySelector<SVGElement>("svg[role=application]");
  assert.ok(chart);
  await act(async () => {
    chart.focus();
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
  await press(chart, "ArrowRight");
  const first = region.textContent;
  assert.match(first, /2026.*Alunos: 3/u);
  await press(chart, "ArrowRight");
  assert.notEqual(region.textContent, first);
  // The note on screen says the same, so it must stay out of what is read aloud.
  assert.equal(host.querySelectorAll("[aria-live], [role=status]").length, 1);
  assert.match(region.textContent ?? "", /sem registro/u);
  assert.ok(host.querySelector(".recharts-tooltip-wrapper [aria-hidden=true]")?.textContent);
  close();
});

function strokes(look: boolean): number {
  const { host, close } = draw("line", look ? LOOK : undefined);
  const path = host.querySelector(".recharts-line-curve")?.getAttribute("d") ?? "";
  close();
  return path.split("M").length - 1;
}

void it("breaks the line at a month without a value, only in the answers of Lápis", () => {
  assert.equal(strokes(true), 2);
  assert.equal(strokes(false), 1);
});

void it("runs a line through the bars of one measure, and reads it once", async () => {
  const { host, close } = draw("bar", { colors: ["var(--chart-1)"], traced: true });
  assert.ok(host.querySelector(".recharts-bar"));
  assert.ok(host.querySelector(".recharts-line-curve"));
  const chart = host.querySelector<SVGElement>("svg[role=application]");
  assert.ok(chart);
  await act(async () => {
    chart.focus();
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
  await press(chart, "ArrowRight");
  assert.equal(host.querySelector("[role=status]")?.textContent?.match(/Alunos/gu)?.length, 1);
  close();
});

void it("reads the heat map cell by cell, an empty one as having no record", async () => {
  const model = chartModel(
    {
      type: "chart",
      result: "r1",
      title: "Alunos por dia",
      ["x"]: "hora",
      ["y"]: "alunos",
      form: "heatmap",
      extra: [],
      split: "dia",
      style: { ...PLAIN, labels: "both" },
      measureTotals: { alunos: 16 },
    },
    {
      window: {
        name: "r1",
        columns: [
          { name: "hora", type: "text" },
          { name: "dia", type: "text" },
          { name: "alunos", type: "number" },
        ],
        rows: [
          { hora: "08:00", dia: "segunda", alunos: 3 },
          { hora: "09:00", dia: "segunda", alunos: 8 },
          { hora: "08:00", dia: "sexta", alunos: 5 },
        ],
        total: 3,
        filters: {},
        cut: false,
      },
    },
  );
  assert.ok(model);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<HeatChart model={model} title="Alunos por dia" />));
  assert.equal(host.querySelectorAll("td[data-spot]").length, 4);
  // Three of the eight at 08:00, though the map as a whole has sixteen.
  assert.equal(host.querySelector("td[data-spot] span")?.textContent, "3 · 38%");
  const grid = host.querySelector<HTMLElement>("[role=group]");
  const region = host.querySelector("[role=status]");
  assert.ok(grid && region);
  act(() => grid.focus());
  assert.equal(region.textContent, "segunda, 08:00: 3 · 38%");
  await press(grid, "ArrowRight");
  assert.equal(region.textContent, "segunda, 09:00: 8 · 100%");
  await press(grid, "ArrowDown");
  assert.equal(region.textContent, "sexta, 09:00: sem registro");
  // The edge holds, and no other element announces the same.
  await press(grid, "ArrowDown");
  assert.equal(region.textContent, "sexta, 09:00: sem registro");
  assert.equal(host.querySelectorAll("[aria-live], [role=status]").length, 1);
  act(() => root.unmount());
  host.remove();
});
