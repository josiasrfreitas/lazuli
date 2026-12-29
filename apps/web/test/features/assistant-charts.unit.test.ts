import assert from "node:assert/strict";
import { it } from "node:test";
import type { AssistantColumn, AssistantRow, ResultWindow } from "@lazuli/api";

import {
  chartSpan,
  type ChartForm,
  type ChartRequest,
} from "../../src/features/assistant/chart-form.js";
import {
  chartColumns,
  chartModel,
  chartRowLimit,
} from "../../src/features/assistant/chart-model.js";
import { colorsFor } from "../../src/features/assistant/chart-style.js";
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
    measureTotals: { alunos: 173, vagas: 22, presenca: 100 },
    ...given,
  };
}

/** As the server sends what it could not prove to add up: without totals. */
function unproven({ measureTotals: _left, ...asked }: ChartRequest): ChartRequest {
  return asked;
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
  assert.deepEqual(stacked?.forms, ["bar", "bar-horizontal", "stacked", "stacked-100", "heatmap"]);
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

void it("draws a heat map of sparse months as the server accepted it, without adding any", () => {
  const sparse = Array.from({ length: 24 }, (_item, index) => ({
    mes: `${String(2022 + Math.floor(index / 6))}-${String((index % 6) * 2 + 1).padStart(2, "0")}`,
    situacao: index % 2 === 0 ? "Pago" : "Aberto",
    alunos: 1,
  }));
  const asked = part("heatmap", { ["x"]: "mes", split: "situacao" });
  assert.equal(drawn(asked, windowOf(sparse))?.rows.length, 24);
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
    { category: "A", code: "A", value: 3, value1: 1 },
    { category: "B", code: "B", value: null, value1: 2 },
  ]);
  assert.deepEqual([model?.shown, model?.total], [2, 2]);
  const twice = windowOf([...split.rows, { faixa: "A", situacao: "ACTIVE", alunos: 9 }]);
  assert.equal(drawn(part("bar", { split: "situacao" }), twice), null);
});

void it("draws the seven largest of twelve series and adds the rest up, a nameless one included", () => {
  const teachers = Array.from({ length: 12 }, (_item, index) =>
    index === 11 ? null : `Professor Exemplo ${String(index + 1)}`,
  );
  const rows = Array.from({ length: 14 }, (_item, index) => index).flatMap((index) =>
    teachers.map((situacao, place) => ({
      mes: `${String(2025 + Math.floor(index / 12))}-${String((index % 12) + 1).padStart(2, "0")}`,
      situacao,
      alunos: place + 1,
    })),
  );
  const asked = part("line", {
    ["x"]: "mes",
    split: "situacao",
    foldedSeries: { shown: 7, total: 12 },
  });
  const model = drawn(asked, windowOf(rows));
  const names = model?.series.map(({ label }) => label) ?? [];
  assert.equal(names.length, 8);
  assert.ok(names.includes("—"));
  assert.equal(names.at(-1), "Outros");
  // The five smallest: 1 + 2 + 3 + 4 + 5.
  assert.ok(model?.rows.every((row) => row["value7"] === 15));
  assert.match(model?.colors.at(-1) ?? "", /muted-foreground/u);
});

void it("gives the whole column to every chart with axes, and a small card to a ring", () => {
  const wide = ["bar", "bar-horizontal", "stacked", "line", "area", "combo", "heatmap"] as const;
  for (const form of [...wide, "stacked-100" as const]) assert.equal(chartSpan(form), "column");
  assert.deepEqual([chartSpan("ring"), chartSpan("pie")], ["narrow", "narrow"]);
});

void it("names each measure in the legend, and none of them alone in the header", () => {
  const model = drawn(part("line", { ["x"]: "mes", extra: ["vagas"] }), months);
  assert.equal(model?.block.series.length, 2);
  assert.equal(model.measure, null);
  assert.equal(drawn(part("line", { ["x"]: "mes", extra: ["faixa"] }), months), null);
});

void it("does not offer to pile measures that may overlap, but draws the pile when asked", () => {
  const seats = windowOf([
    { faixa: "Turma A", vagas: 12, alunos: 9 },
    { faixa: "Turma B", vagas: 10, alunos: 10 },
  ]);
  const given = { ["y"]: "vagas", extra: ["alunos"] };
  assert.deepEqual(drawn(part("bar", given), seats)?.forms, ["bar", "bar-horizontal"]);
  assert.equal(drawn(part("stacked", given), seats)?.form, "stacked");
});

void it("offers a ring of percentages only when they make a whole", () => {
  const asked = part("bar", { ["y"]: "presenca" });
  assert.ok(drawn(asked, shares([40, 60]))?.forms.includes("ring"));
  assert.ok(!drawn(asked, shares([90, 85]))?.forms.includes("ring"));
  // Not even when the answer asks for it: the server refuses it by the same rule.
  assert.equal(drawn(part("ring", { ["y"]: "presenca" }), shares([90, 85])), null);
});

void it("offers no ring and no pile for what the server did not prove to add up", () => {
  assert.deepEqual(drawn(unproven(part("bar")), bands)?.forms, ["bar", "bar-horizontal"]);
  const piled = drawn(unproven(part("bar", { split: "situacao" })), split);
  assert.deepEqual(piled?.forms, ["bar", "bar-horizontal", "heatmap"]);
});

void it("gives each category its own color and leaves the uninformed one grey", () => {
  const colors = colorsFor(["A", "Não informada", ..."BCDEFGH"]);
  assert.equal(new Set(colors).size, colors.length);
  assert.match(colors[1] ?? "", /muted-foreground/u);
  assert.equal(colors[2], "var(--chart-2)");
});

void it("reads a split whole, so the notice counts categories and each one is complete", () => {
  const asked = part("bar", { split: "situacao" });
  assert.deepEqual(chartColumns(asked), ["faixa", "alunos", "situacao"]);
  assert.equal(chartRowLimit(asked), 5000);
  assert.equal(chartRowLimit(part("bar")), 120);
  const series = Array.from({ length: 8 }, (_item, index) => `S${String(index)}`);
  // Series by series, as a grouping may send them: the first category ends 1,400 rows later.
  const rows = series.flatMap((situacao) =>
    Array.from({ length: 200 }, (_item, index) => ({
      faixa: `T${String(index)}`,
      situacao,
      alunos: 1,
    })),
  );
  const model = drawn(asked, windowOf(rows));
  assert.deepEqual([model?.shown, model?.total], [24, 200]);
  assert.ok(
    model?.rows.every((row) => Object.values(row).filter((value) => value === 1).length === 8),
  );
});

void it("keeps the place of a month without a record, and says nothing of its value", () => {
  const gap = windowOf([
    { mes: "2026-03", alunos: 4 },
    { mes: "2025-12", alunos: 2 },
    { mes: "2026-01", alunos: 3 },
  ]);
  const model = drawn(part("line", { ["x"]: "mes" }), gap);
  assert.deepEqual(model?.rows, [
    { category: "2025-12", code: "2025-12", value: 2 },
    { category: "2026-01", code: "2026-01", value: 3 },
    { category: "2026-02", code: "2026-02" },
    { category: "2026-03", code: "2026-03", value: 4 },
  ]);
  assert.deepEqual([model?.shown, model?.total], [3, 3]);
});

void it("offers no line when a month comes twice", () => {
  const twice = windowOf([...months.rows, { mes: "2026-01", alunos: 9, vagas: 1 }]);
  assert.deepEqual(drawn(part("bar", { ["x"]: "mes" }), twice)?.forms, ["bar"]);
  assert.equal(drawn(part("line", { ["x"]: "mes" }), twice), null);
  assert.equal(drawn(part(null, { ["x"]: "mes" }), twice)?.form, "bar");
});

void it("draws nothing without a single value, and counts a zero as one", () => {
  const blank = windowOf(months.rows.map((row) => ({ ...row, alunos: null })));
  assert.equal(drawn(part("line", { ["x"]: "mes" }), blank), null);
  assert.equal(drawn(part("bar", { ["x"]: "mes" }), blank), null);
  const zero = windowOf(months.rows.map((row) => ({ ...row, alunos: 0 })));
  assert.equal(drawn(part("line", { ["x"]: "mes" }), zero)?.form, "line");
});

void it("spaces an axis evenly and lays bars down only as asked", () => {
  assert.deepEqual(axisTicks({ min: 0, max: 150, labelBars: false }), [0, 50, 100, 150]);
  const labels = Array.from({ length: 20 }, (_item, index) => String(index));
  const shape = { labels, bars: true, time: false, base: 232 };
  assert.equal(chartShape(shape).horizontal, true);
  assert.equal(chartShape({ ...shape, lying: false }).horizontal, false);
});
