import assert from "node:assert/strict";
import { it } from "node:test";
import type { AssistantColumn, AssistantRow, ResultRequest, ResultWindow } from "@lazuli/api";

import type { ChartForm, ChartRequest } from "../../src/features/assistant/chart-form.js";
import {
  chartColumns,
  chartModel,
  chartRowLimit,
  colorsFor,
} from "../../src/features/assistant/chart-model.js";
import { readWindows } from "../../src/features/assistant/use-result.js";
import { axisTicks, chartShape } from "../../src/features/inicio/answer/chart-rules.js";

const COLUMNS: AssistantColumn[] = [
  { name: "faixa", type: "text" },
  { name: "mes", type: "text", unit: "month" },
  { name: "situacao", type: "text", values: { ACTIVE: "Ativo", PAUSED: "Trancado" } },
  { name: "alunos", type: "number" },
  { name: "vagas", type: "number" },
  { name: "presenca", type: "number", unit: "percent" },
];

function windowOf(rows: AssistantRow[], total = rows.length): ResultWindow {
  return { name: "r1", columns: COLUMNS, rows, total, filters: {}, cut: false };
}

function part(form: ChartForm | null, given: Partial<ChartRequest> = {}): ChartRequest {
  return {
    type: "chart",
    result: "r1",
    title: "Alunos",
    ["x"]: "faixa",
    ["y"]: "alunos",
    ...(form ? { form, extra: [], split: null } : {}),
    ...given,
  };
}

function drawn(asked: ChartRequest, window: ResultWindow): ReturnType<typeof chartModel> {
  return chartModel(asked, { window });
}

function shares(values: number[]): ResultWindow {
  return windowOf(values.map((presenca, index) => ({ faixa: `F${String(index)}`, presenca })));
}

const bands = windowOf([
  { faixa: "Crianças", alunos: 54 },
  { faixa: "Adolescentes", alunos: 110 },
  { faixa: "Não informada", alunos: 9 },
]);
const months = windowOf(
  ["2026-01", "2026-02", "2026-03"].map((mes, index) => ({ mes, alunos: index + 1, vagas: 2 })),
);
const split = windowOf([
  { faixa: "A", situacao: "ACTIVE", alunos: 3 },
  { faixa: "A", situacao: "PAUSED", alunos: 1 },
  { faixa: "B", situacao: "PAUSED", alunos: 2 },
]);

void it("draws the form that was asked and offers only those that serve the data", () => {
  for (const form of ["bar", "bar-horizontal", "ring", "pie"] as const) {
    const model = drawn(part(form), bands);
    assert.equal(model?.form, form);
    assert.deepEqual(model?.forms, ["bar", "bar-horizontal", "ring", "pie"]);
  }
  for (const form of ["bar", "line", "area"] as const) {
    const model = drawn(part(form, { ["x"]: "mes" }), months);
    assert.equal(model?.form, form);
    assert.deepEqual(model?.forms, ["bar", "line", "area"]);
  }
  const stacked = drawn(part("stacked", { split: "situacao" }), split);
  assert.equal(stacked?.block.layout, "stacked");
  assert.deepEqual(stacked?.forms, ["bar", "bar-horizontal", "stacked"]);
});

void it("refuses a form the data cannot carry instead of drawing another", () => {
  assert.equal(drawn(part("line"), bands), null);
  assert.equal(drawn(part("stacked"), bands), null);
  assert.equal(drawn(part("ring", { split: "situacao" }), split), null);
  const owing = windowOf([
    { faixa: "A", alunos: -1 },
    { faixa: "B", alunos: 4 },
  ]);
  assert.equal(drawn(part("pie"), owing), null);
  const nine = windowOf(
    Array.from({ length: 9 }, (_item, index) => ({ faixa: `F${String(index)}`, alunos: 1 })),
  );
  assert.equal(drawn(part("ring"), nine), null);
  assert.deepEqual(drawn(part("bar"), nine)?.forms, ["bar", "bar-horizontal"]);
});

void it("keeps the asked form in the list after the reader picks another", () => {
  const picked = chartModel(part("ring"), { window: bands, chosen: "bar" });
  assert.equal(picked?.form, "bar");
  assert.ok(picked.forms.includes("ring"));
});

void it("opens a chart without a form as before: a line over time, bars lying down for long names", () => {
  assert.equal(drawn(part(null, { ["x"]: "mes" }), months)?.form, "line");
  assert.equal(drawn(part(null), bands)?.form, "bar");
  const teachers = windowOf(
    Array.from({ length: 7 }, (_item, index) => ({
      faixa: `Professor Exemplo ${String(index)}`,
      alunos: index,
    })),
  );
  assert.equal(drawn(part(null), teachers)?.form, "bar-horizontal");
});

void it("turns a split into named series, with nothing where a pair is missing", () => {
  const model = drawn(part("stacked", { split: "situacao" }), split);
  assert.deepEqual(
    model?.block.series.map((one) => one.label),
    ["Ativo", "Trancado"],
  );
  assert.deepEqual(model?.rows, [
    { category: "A", value: 3, value1: 1 },
    { category: "B", value: null, value1: 2 },
  ]);
  assert.deepEqual([model?.shown, model?.total], [2, 2]);
  const twice = windowOf([...split.rows, { faixa: "A", situacao: "ACTIVE", alunos: 9 }]);
  assert.equal(drawn(part("bar", { split: "situacao" }), twice), null);
});

void it("names each measure in the legend, and none of them alone in the header", () => {
  const model = drawn(part("line", { ["x"]: "mes", extra: ["vagas"] }), months);
  assert.equal(model?.block.series.length, 2);
  assert.equal(model.measure, null);
  assert.equal(drawn(part("line", { ["x"]: "mes", extra: ["faixa"] }), months), null);
});

void it("offers a ring of percentages only when they make a whole", () => {
  const asked = part("bar", { ["y"]: "presenca" });
  assert.ok(drawn(asked, shares([40, 60]))?.forms.includes("ring"));
  assert.ok(!drawn(asked, shares([90, 85]))?.forms.includes("ring"));
});

void it("gives each category its own color and leaves the uninformed one grey", () => {
  const colors = colorsFor(["A", "Não informada", ..."BCDEFGH"]);
  assert.equal(new Set(colors).size, colors.length);
  assert.match(colors[1] ?? "", /muted-foreground/u);
  assert.equal(colors[2], "var(--chart-2)");
});

void it("reads every row of a split, past what one window holds", async () => {
  const asked = part("stacked", { split: "situacao" });
  assert.deepEqual(chartColumns(asked), ["faixa", "alunos", "situacao"]);
  const offsets: number[] = [];
  const request = { result: "r1", columns: ["alunos"], offset: 0, limit: 120 };
  const read = ({ offset, limit }: Omit<ResultRequest, "conversation">): Promise<ResultWindow> => {
    offsets.push(offset);
    const rows = Array.from({ length: Math.min(limit, 300 - offset) }, () => ({ alunos: 1 }));
    return Promise.resolve(windowOf(rows, 300));
  };
  const whole = await readWindows(read, { request, upTo: chartRowLimit(asked) });
  assert.equal(whole.rows.length, 300);
  assert.deepEqual(offsets, [0, 120, 240]);
  const single = await readWindows(read, { request, upTo: chartRowLimit(part("bar")) });
  assert.equal(single.rows.length, 120);
});

void it("spaces an axis evenly and lays bars down only as asked", () => {
  assert.deepEqual(axisTicks({ min: 0, max: 150, labelBars: false }), [0, 50, 100, 150]);
  const labels = Array.from({ length: 20 }, (_item, index) => String(index));
  const shape = { labels, bars: true, time: false, base: 232 };
  assert.equal(chartShape(shape).horizontal, true);
  assert.equal(chartShape({ ...shape, lying: false }).horizontal, false);
});
