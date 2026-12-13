import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import {
  buildChartWorkbook,
  ChartWorkbookError,
  type ChartWorkbook,
} from "../../src/exports/chart-workbook.js";

const now = new Date("2026-01-02T02:15:00Z");
const sample: ChartWorkbook = {
  title: "A & B <teste>",
  filters: [{ label: "Ano", value: "2025" }],
  columns: [
    { key: "month", label: "Mês", type: "text" },
    { key: "count", label: "Quantidade", type: "integer" },
    { key: "price", label: "Preço", type: "money" },
    { key: "ratio", label: "Taxa", type: "percentage" },
    { key: "day", label: "Data", type: "date" },
    { key: "mean", label: "Média", type: "decimal" },
  ],
  rows: [
    {
      month: "Jan",
      count: 12,
      price: 32.25,
      ratio: 0.25,
      day: "2025-01-01",
      mean: 3.5,
      private: "omitido",
    },
  ],
  chart: {
    category: "month",
    series: [
      { column: "count", kind: "bar" },
      { column: "mean", kind: "line" },
    ],
  },
  totals: ["count", "price"],
};
async function unpack(overrides: Partial<ChartWorkbook> = {}): Promise<Record<string, string>> {
  const entries = unzipSync(await buildChartWorkbook({ ...sample, ...overrides }, now));
  return Object.fromEntries(Object.entries(entries).map(([key, value]) => [key, strFromU8(value)]));
}
const chartPath = "xl/charts/chart1.xml";
const dataPath = "xl/worksheets/sheet2.xml";
const strings = "xl/sharedStrings.xml";
const workbook = "xl/workbook.xml";
for (const count of [1, 12, 500]) {
  void test(`combined chart links ${count} rows without the totals`, async () => {
    const files = await unpack({ rows: Array.from({ length: count }, () => sample.rows[0] ?? {}) });
    assert.deepEqual(files[workbook]?.match(/<sheet name="[^"]+"/g), [
      '<sheet name="Gráfico"',
      '<sheet name="Dados"',
    ]);
    const xml = files[chartPath] ?? "";
    assert.match(xml, /<c:barChart>.*<c:grouping val="clustered"/s);
    assert.match(xml, /<c:lineChart>/);
    assert.match(xml, /A &amp; B &lt;teste&gt;/);
    assert.match(xml, /<c:legend>/);
    assert.deepEqual(
      [...xml.matchAll(/<c:f>(.*?)<\/c:f>/g)].map((match) => match[1]),
      [
        "'Dados'!$B$1",
        `'Dados'!$A$2:$A$${count + 1}`,
        `'Dados'!$B$2:$B$${count + 1}`,
        "'Dados'!$F$1",
        `'Dados'!$A$2:$A$${count + 1}`,
        `'Dados'!$F$2:$F$${count + 1}`,
      ],
    );
    assert.ok(files[dataPath]?.includes(`<f>SUM(B2:B${count + 1})</f>`));
  });
}
void test("stacked columns and area share the category axis", async () => {
  const files = await unpack({
    chart: {
      category: "month",
      series: [
        { column: "count", kind: "bar", stack: "a" },
        { column: "price", kind: "bar", stack: "a" },
        { column: "mean", kind: "area" },
      ],
    },
  });
  assert.match(
    files[chartPath] ?? "",
    /<c:barChart>.*grouping val="stacked".*overlap val="100".*<c:areaChart>/s,
  );
});
void test("formatted data, selected totals and São Paulo time", async () => {
  const files = await unpack();
  assert.match(files[strings] ?? "", /Ano: 2025.*Gerado em 01\/01\/2026, 23:15.*Total/s);
  const data = files[dataPath] ?? "";
  assert.match(data, /ySplit="1".*state="frozen"/);
  assert.deepEqual(data.match(/<f>.*?<\/f>/g), ["<f>SUM(B2:B2)</f>", "<f>SUM(C2:C2)</f>"]);
  const styles = files["xl/styles.xml"] ?? "";
  for (const format of ["@", "#,##0", "&quot;R$&quot; #,##0.00", "0.00%", "dd/mm/yyyy", "#,##0.00"])
    assert.ok(styles.includes(`formatCode="${format}"`), styles);
  assert.match(data, /<v>32.25<\/v>.*<v>0.25<\/v>.*<v>45658<\/v>/);
  assert.ok(!Object.values(files).join("").includes("omitido"));
  assert.doesNotMatch(Object.keys(files).join("\n"), /docProps\//i);
  assert.doesNotMatch(Object.values(files).join(""), /author|creator|company|lastModifiedBy/i);
});
void test("table alone stores formula-like input only as shared strings", async () => {
  const values = ["=1+2", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1"];
  const files = await unpack({
    chart: null,
    columns: [{ key: "text", label: "=A1", type: "text" }],
    rows: values.map((text) => ({ text })),
    totals: [],
  });
  assert.equal(files[chartPath], undefined);
  assert.equal(files[dataPath], undefined);
  assert.match(files[workbook] ?? "", /<sheet name="Dados"/);
  const sheet = files["xl/worksheets/sheet1.xml"] ?? "";
  assert.doesNotMatch(sheet, /<f>/);
  assert.equal(sheet.match(/t="s"/g)?.length, values.length + 1);
  for (const value of values) assert.ok(files[strings]?.includes(value));
});
void test("empty result omits formulas and chart", async () => {
  const files = await unpack({ rows: [] });
  assert.match(files[strings] ?? "", /Sem dados/);
  assert.equal(files[chartPath], undefined);
  assert.doesNotMatch(files[dataPath] ?? "", /<f>/);
});
void test("rejects invalid references, non-numeric series and oversized data", async () => {
  const cases: Partial<ChartWorkbook>[] = [
    { chart: { category: "unknown", series: [{ column: "count", kind: "line" }] } },
    { chart: { category: "month", series: [{ column: "unknown", kind: "line" }] } },
    { chart: { category: "month", series: [{ column: "day", kind: "bar" }] } },
    { totals: ["unknown"] },
    { totals: ["month"] },
    { rows: Array.from({ length: 5001 }, () => ({})) },
  ];
  for (const input of cases)
    await assert.rejects(buildChartWorkbook({ ...sample, ...input }, now), ChartWorkbookError);
});

void test("value axis has no title by default", async () => {
  const files = await unpack();
  const axis = files[chartPath]?.match(/<c:valAx>.*?<\/c:valAx>/s)?.[0];
  assert.ok(axis);
  assert.doesNotMatch(axis, /<c:title>/);
});

void test("value axis uses the supplied label as text", async () => {
  const files = await unpack({
    chart: {
      category: "month",
      valueAxisLabel: "A & B",
      series: [{ column: "count", kind: "bar" }],
    },
  });
  const axis = files[chartPath]?.match(/<c:valAx>.*?<\/c:valAx>/s)?.[0];
  assert.match(axis ?? "", /<c:title>.*<a:t>A &amp; B<\/a:t>/s);
});

void test("only line series disable smoothing in a combined chart", async () => {
  const files = await unpack();
  const xml = files[chartPath] ?? "";
  const line = xml.match(/<c:lineChart>.*?<\/c:lineChart>/s)?.[0];
  assert.match(line ?? "", /<c:smooth val="0"\/><\/c:ser>/);
  assert.doesNotMatch(xml.match(/<c:barChart>.*?<\/c:barChart>/s)?.[0] ?? "", /<c:smooth/);
});
