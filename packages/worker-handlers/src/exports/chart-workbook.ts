import writeXlsxFile from "write-excel-file/node";
import type { Cell, Row } from "write-excel-file";
import { addChart, columnLetter } from "./native-chart.js";
import { cellWidth, headingWidth, moneyFormat, workbookHeader } from "./workbook.js";

const formats = {
  integer: "#,##0",
  decimal: "#,##0.00",
  money: moneyFormat,
  percentage: "0.00%",
  date: "dd/mm/yyyy",
  text: "@",
};
type Column = { key: string; label: string; type: keyof typeof formats };
export type ChartSeries = {
  column: string;
  kind: "bar" | "line" | "area";
  stack?: string | undefined;
};
/** Use reais, fractional percentages and YYYY-MM-DD calendar dates. */
export type ChartWorkbook = {
  title: string;
  filters: { label: string; value: string }[];
  columns: Column[];
  rows: Record<string, string | number | null>[];
  chart: { category: string; valueAxisLabel?: string | undefined; series: ChartSeries[] } | null;
  totals?: string[];
};
export class ChartWorkbookError extends Error {}
const moneyPadding = 6;
const numericPadding = 3;
const maxRows = 5000;
const maxColumns = 16_384;
const generatedTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
  timeStyle: "short",
});

function columnMap(columns: Column[]): Map<string, Column> {
  const keys = new Map(columns.map((column) => [column.key, column]));
  if (keys.size === 0 || keys.size !== columns.length || keys.size > maxColumns)
    throw new ChartWorkbookError("Colunas inválidas");
  for (const column of columns) {
    if (!Object.hasOwn(formats, column.type))
      throw new ChartWorkbookError("Tipo de coluna inválido");
  }
  return keys;
}

function validate({ columns, rows, chart, totals }: ChartWorkbook): void {
  if (rows.length > maxRows) throw new ChartWorkbookError("Limite de 5.000 linhas excedido");
  const keys = columnMap(columns);
  function lookup(key: string): Column {
    const column = keys.get(key);
    if (!column) throw new ChartWorkbookError("Coluna desconhecida");
    return column;
  }
  function numeric(key: string): void {
    const { type } = lookup(key);
    if (type === "date" || type === "text") throw new ChartWorkbookError("Coluna não numérica");
  }
  for (const key of totals ?? []) numeric(key);
  if (chart) {
    lookup(chart.category);
    if (chart.series.length === 0) throw new ChartWorkbookError("Gráfico sem séries");
    for (const { column, kind } of chart.series) {
      numeric(column);
      if (!["bar", "line", "area"].includes(kind)) throw new ChartWorkbookError("Série inválida");
    }
  }
}

function dataValue(type: Column["type"], value: string | number | null | undefined): Cell {
  if (value === null) return null;
  const format = formats[type];
  if (type === "text") {
    if (typeof value === "string") return { type: String, value, format };
    throw new ChartWorkbookError("Texto inválido");
  }
  if (type === "date") return dateCell(value);
  if (validNumber(type, value)) return { type: Number, value, format };
  throw new ChartWorkbookError("Número inválido");
}

function dateCell(value: string | number | undefined): Cell {
  if (typeof value === "string") {
    const date = new Date(value);
    if (Number.isFinite(date.getTime()) && date.toISOString().split("T")[0] === value)
      return { type: Date, value: date, format: formats.date };
  }
  throw new ChartWorkbookError("Data inválida");
}

function validNumber(type: Column["type"], value: string | number | undefined): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    (type !== "integer" || Number.isInteger(value))
  );
}

function dataSheet({ columns, rows, totals }: ChartWorkbook): {
  data: Row[];
  widths: { width: number }[];
} {
  const widths = columns.map(({ label }) => ({ width: headingWidth(label) }));
  const data: Row[] = [workbookHeader(columns.map(({ label }) => label))];
  for (const [index, row] of rows.entries()) {
    data.push(
      columns.map(({ key, type }, position): Cell => {
        const value = Object.hasOwn(row, key) ? row[key] : undefined;
        const cell = dataValue(type, value);
        const size = widths[position];
        if (size && value !== null)
          size.width = cellWidth(
            size.width,
            typeof value === "number"
              ? value.toLocaleString("pt-BR").length +
                  (type === "money" ? moneyPadding : numericPadding)
              : String(value).length,
          );
        return {
          ...cell,
          backgroundColor: index % 2 ? "#EEF4FA" : "#FFFFFF",
          color: "#203753",
          height: 22,
          alignVertical: "center",
        };
      }),
    );
  }
  if (rows.length === 0) data.push([{ type: String, value: "Sem dados" }]);
  else if (totals?.length) {
    const labelIndex = columns.findIndex(({ key }) => !totals.includes(key));
    data.push(
      columns.map(({ key, type }, index): Cell => {
        const letter = columnLetter(index);
        const style = { fontWeight: "bold", backgroundColor: "#DCEAF6", height: 25 } as const;
        return totals.includes(key)
          ? {
              ...style,
              type: "Formula",
              value: `SUM(${letter}2:${letter}${rows.length + 1})`,
              format: formats[type],
            }
          : { ...style, type: String, value: index === labelIndex ? "Total" : "" };
      }),
    );
  }
  return { data, widths };
}

export async function buildChartWorkbook(input: ChartWorkbook, generatedAt: Date): Promise<Buffer> {
  validate(input);
  const { data, widths } = dataSheet(input);
  const { chart, title, filters, rows } = input;
  if (!chart)
    return writeXlsxFile(data, {
      buffer: true,
      sheet: "Dados",
      columns: widths,
      stickyRowsCount: 1,
    });
  const cover: Row[] = [
    [
      {
        type: String,
        value: title,
        fontWeight: "bold",
        fontSize: 16,
        color: "#FFFFFF",
        backgroundColor: "#142F4D",
        height: 34,
        alignVertical: "center",
      },
    ],
    ...filters.map(({ label, value }): Row => [
      { type: String, value: `${label}: ${value}`, wrap: true, color: "#203753" },
    ]),
    [
      {
        type: String,
        value: `Gerado em ${generatedTime.format(generatedAt)}`,
        color: "#536376",
        height: 22,
      },
    ],
  ];
  if (rows.length === 0) cover.push([{ type: String, value: "Sem dados" }]);
  const bytes = await writeXlsxFile([cover, data], {
    buffer: true,
    sheets: ["Gráfico", "Dados"],
    columns: [[{ width: 64 }], widths],
    stickyRowsCount: 1,
    showGridLines: false,
  });
  return rows.length > 0
    ? addChart(bytes, { ...input, chart, anchorRow: cover.length + 1 })
    : bytes;
}
