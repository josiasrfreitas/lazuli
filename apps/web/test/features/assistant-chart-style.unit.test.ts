import assert from "node:assert/strict";
import { it } from "node:test";
import type { AssistantColumn, AssistantRow, ResultWindow } from "@lazuli/api";

import type { ChartRequest } from "../../src/features/assistant/chart-form.js";
import { chartModel, type ChartModel } from "../../src/features/assistant/chart-model.js";
import { markWriter, PLAIN, shareText } from "../../src/features/assistant/chart-style.js";

type Style = typeof PLAIN;

const COLUMNS: AssistantColumn[] = [
  { name: "turma", type: "text" },
  { name: "mes", type: "text", unit: "month" },
  {
    name: "situacao",
    type: "text",
    values: { PAID: "Paga", OVERDUE: "Em atraso", UPCOMING: "A vencer" },
  },
  { name: "alunos", type: "number" },
  { name: "vagas", type: "number" },
];

function windowOf(rows: AssistantRow[]): ResultWindow {
  return { name: "r1", columns: COLUMNS, rows, total: rows.length, filters: {}, cut: false };
}

function totals(window: ResultWindow, names: string[]): Record<string, number> {
  return Object.fromEntries(names.map((name) => [name, totalOf(window, name)]));
}

function totalOf({ rows }: ResultWindow, name: string): number {
  return rows.reduce((sum, row) => sum + Number(row[name] ?? 0), 0);
}

function draw(
  window: ResultWindow,
  {
    style,
    proven = true,
    ...given
  }: { style?: Partial<Style>; proven?: boolean } & Omit<Partial<ChartRequest>, "style">,
): ChartModel {
  const measure = given["y"] ?? "alunos";
  const model = chartModel(
    {
      type: "chart",
      // The server's account of the whole result.
      ...(proven ? { measureTotals: totals(window, [measure, ...(given.extra ?? [])]) } : {}),
      result: "r1",
      title: "Alunos",
      ["x"]: "turma",
      ["y"]: "alunos",
      form: "bar",
      extra: [],
      split: null,
      ...given,
      style: { ...PLAIN, ...style },
    },
    { window },
  );
  assert.ok(model);
  return model;
}

function written(model: ChartModel): string[] {
  const write = markWriter(model.style.labels, model);
  assert.ok(write);
  return model.rows.map((row) => write(row, "value").replaceAll("\u00A0", " "));
}

const classes = windowOf(
  [4, 9, 1, 6].map((alunos, index) => ({ turma: `T${String(index + 1)}`, alunos })),
);
const bySituation = windowOf([
  { turma: "A", situacao: "PAID", alunos: 3 },
  { turma: "A", situacao: "OVERDUE", alunos: 1 },
  { turma: "B", situacao: "PAID", alunos: 2 },
]);

function names({ rows }: ChartModel): string[] {
  return rows.map((row) => row.category);
}

function order(sort: Style["sort"]): string[] {
  return names(draw(classes, { style: { sort } }));
}

void it("puts the categories in the order that was asked", () => {
  assert.deepEqual(order("value-desc"), ["T2", "T4", "T1", "T3"]);
  assert.deepEqual(order("value-asc"), ["T3", "T1", "T4", "T2"]);
  assert.deepEqual(order("label"), ["T1", "T2", "T3", "T4"]);
});

void it("adds the rest up under its own name, and leaves nothing out of the total", () => {
  const model = draw(classes, { style: { sort: "value-desc", top: 2, labels: "both" } });
  assert.deepEqual(names(model), ["T2", "T4", "Outros"]);
  assert.deepEqual(written(model), ["9 · 45%", "6 · 30%", "5 · 25%"]);
  assert.deepEqual([model.shown, model.total], [4, 4]);
  assert.match(model.pointColors[2] ?? "", /muted-foreground/u);
});

void it("writes the share of the whole result, not of the categories that fit", () => {
  const many = windowOf(
    Array.from({ length: 50 }, (_item, index) => ({ turma: `T${String(index)}`, alunos: 1 })),
  );
  const model = draw(many, { style: { labels: "percent" } });
  assert.equal(model.rows.length, 24);
  assert.equal(written(model)[0], "2%");
});

void it("writes shares of the server's total when only the first rows arrive", () => {
  const first = windowOf(
    Array.from({ length: 120 }, (_item, index) => ({ turma: `T${String(index)}`, alunos: 1 })),
  );
  // The row left out holds 280 of the 400.
  const cut = { ...first, total: 121 };
  const model = draw(cut, { measureTotals: { alunos: 400 }, style: { labels: "percent" } });
  assert.equal(written(model)[0], "0%");
  assert.equal(model.totals?.get("value"), 400);
});

void it("writes the value alone when the server gave no total to share", () => {
  const model = draw(classes, { proven: false, style: { labels: "both" } });
  assert.deepEqual(written(model), ["4", "9", "1", "6"]);
});

void it("sets the highlighted category apart, unless it went into the rest", () => {
  const apart = draw(classes, { style: { highlight: ["T3"] } });
  const [first, , third] = apart.pointColors;
  assert.equal(third, "var(--chart-1)");
  assert.notEqual(first, third);
  const folded = draw(classes, { style: { sort: "value-desc", top: 2, highlight: ["T3"] } });
  assert.equal(folded.pointColors[0], "var(--chart-1)");
});

void it("gives a status its own color, and grey to a name that is none", () => {
  const model = draw(bySituation, {
    form: "stacked",
    split: "situacao",
    style: { palette: "status" },
  });
  assert.deepEqual(
    model.series.map(({ label }) => label),
    ["Paga", "Em atraso"],
  );
  assert.match(model.colors[0] ?? "", /success/u);
  assert.match(model.colors[1] ?? "", /destructive/u);
});

void it("shades one hue by value, the highest the strongest", () => {
  const { pointColors } = draw(classes, { style: { palette: "sequential" } });
  const strength = pointColors.map((color) => Number(/(\d+)%/u.exec(color)?.[1]));
  assert.deepEqual(
    strength.toSorted((left, right) => right - left),
    [1, 3, 0, 2].map((index) => strength[index]),
  );
});

void it("fills each bar with the shares of its own category", () => {
  const model = draw(bySituation, {
    form: "stacked-100",
    split: "situacao",
    style: { labels: "percent" },
  });
  assert.equal(model.block.layout, "stacked");
  assert.deepEqual(written(model), ["75%", "100%"]);
  assert.equal(shareText(1, 0), "0%");
});

void it("draws a second measure as a line over the bars", () => {
  const seats = windowOf([
    { mes: "2026-01", alunos: 4, vagas: 6 },
    { mes: "2026-02", alunos: 5, vagas: 6 },
  ]);
  const model = draw(seats, { form: "combo", ["x"]: "mes", extra: ["vagas"] });
  assert.deepEqual(
    model.block.series.map(({ mark }) => mark),
    ["bar", "line"],
  );
  assert.ok(model.forms.includes("combo"));
});

void it("draws one measure as bars and line only when that is what was asked", () => {
  const months = windowOf([
    { mes: "2026-01", alunos: 4 },
    { mes: "2026-02", alunos: 5 },
    { mes: "2026-03", alunos: 6 },
  ]);
  const model = draw(months, { form: "combo", ["x"]: "mes" });
  assert.equal(model.form, "combo");
  // One entry: the legend and the note would otherwise say the measure twice.
  assert.equal(model.block.series.length, 1);
  assert.ok(!draw(months, { form: "line", ["x"]: "mes" }).forms.includes("combo"));
});

void it("keeps the reference the server worked out, whatever the chart shows", () => {
  const model = draw(classes, {
    referenceValue: 5,
    style: { reference: "mean", top: 1, sort: "value-desc" },
  });
  assert.equal(model.reference, 5);
});

void it("says what a long timeline leaves out, even with a tail asked for", () => {
  const years = windowOf(
    Array.from({ length: 130 }, (_item, index) => ({
      mes: `${String(2010 + Math.floor(index / 12))}-${String((index % 12) + 1).padStart(2, "0")}`,
      alunos: 1,
    })),
  );
  const model = draw(years, { form: "line", ["x"]: "mes", style: { top: 3 } });
  assert.ok(!names(model).includes("Outros"));
  assert.ok(model.shown < model.total);
  assert.equal(model.shown, model.rows.length);
});
