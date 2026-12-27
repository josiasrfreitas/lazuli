"use client";
import { useState, type ReactElement } from "react";
import { BlockChart } from "../catalog-blocks/block-chart";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui/components/segmented-control";
import { categoryLabel, chartRows, MAX_PANELS } from "../catalog-blocks/chart-rows";
import { BlockTable, useTableSort } from "../catalog-blocks/block-table";
import { formatValue } from "../catalog-blocks/format";
import type { CellValue, OkResult, Row, ResultColumn } from "../catalog-blocks/spec";
import motion from "./motion.module.css";

export { chartRows } from "../catalog-blocks/chart-rows";

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const labels: Record<string, string> = {
  PAID: "Paga",
  OVERDUE: "Vencida",
  UPCOMING: "A vencer após este mês",
  DUE_THIS_MONTH: "A vencer neste mês, sem vencidas",
  TUITION: "Mensalidade",
  MATERIAL: "Material",
  ENROLLMENT_FEE: "Taxa de matrícula",
  OTHER: "Outro",
};
const MAX_AXES = 3;
const MONTHS = 12;
function ordinal(month: string): number {
  const [year, number] = month.split("-");
  return Number(year) * MONTHS + Number(number);
}
function continuous(categories: string[]): boolean {
  return categories.every(
    (month, index) => index === 0 || ordinal(month) === ordinal(categories[index - 1]!) + 1,
  );
}
const numeric = (column: ResultColumn): boolean =>
  column.type === "money" || column.type === "number";

export function localRows(rows: Row[]): Row[] {
  const localized = rows.map((row) => {
    const result = { ...row };
    for (const key of ["situacao", "tipo_cobranca"])
      if (typeof row[key] === "string") result[key] = labels[row[key]] ?? row[key];
    return result;
  });
  for (const key of Object.keys(localized[0] ?? {})) {
    if (key.endsWith("_id")) labelEntities(localized, key.slice(0, -"_id".length));
  }
  return localized;
}
// The matrix uses display strings as keys. Give each ID a unique, stable label,
// including when an existing name already ends with a generated suffix.
function labelEntities(rows: Record<string, CellValue>[], key: string): void {
  const idKey = key + "_id";
  const byId = new Map<string, string>();
  for (const row of rows) {
    const id = row[idKey];
    if (typeof id === "string") byId.set(id, String(row[key]));
  }
  disambiguate(byId);
  for (const row of rows) {
    const id = row[idKey];
    if (typeof id === "string") row[key] = byId.get(id)!;
  }
}
function disambiguate(byId: Map<string, string>): void {
  const used = new Set(byId.values());
  const counts = new Map<string, number>();
  for (const name of byId.values()) counts.set(name, (counts.get(name) ?? 0) + 1);
  const suffix = new Map<string, number>();
  for (const id of [...byId.keys()].toSorted()) {
    const name = byId.get(id)!;
    if (counts.get(name) === 1) continue;
    let index = suffix.get(name) ?? 0;
    let label: string;
    do {
      index++;
      label = name + " · " + String(index);
    } while (used.has(label));
    used.add(label);
    suffix.set(name, index);
    byId.set(id, label);
  }
}
function values(rows: Row[], key?: string): CellValue[] {
  return key
    ? [...new Set(rows.map((row) => row[key] ?? null))].toSorted((left, right) =>
        categoryLabel(left).localeCompare(categoryLabel(right), "pt-BR"),
      )
    : [""];
}
function Charts({
  rows,
  dimensions,
  measure,
}: {
  rows: Row[];
  dimensions: string[];
  measure: ResultColumn;
}): ReactElement | null {
  const [axis, series, facet] = dimensions;
  const panels = values(rows, facet);
  if (!axis) return null;
  if (dimensions.length > MAX_AXES || panels.length > MAX_PANELS)
    return (
      <p className="text-caption text-muted-foreground">
        Somente tabela para mais de três dimensões ou doze painéis.
      </p>
    );
  const categories = values(rows, axis);
  const groups = values(rows, series);
  const amounts = rows.map((row) => Number(row[measure.name]));
  const domain: [number, number] = [Math.min(0, ...amounts), Math.max(1, ...amounts)];
  const line = axis === "mes" && continuous(categories.map(String));
  const seriesColumns = groups.map((name, index) => ({
    ...measure,
    name: "v" + index,
    label: categoryLabel(name) || measure.label,
  }));
  const columns: ResultColumn[] = [
    {
      name: "category",
      label: axis,
      type: axis === "mes" ? "date" : "category",
      identifiesPerson: axis === "pagador",
    },
    ...seriesColumns,
  ];
  return (
    <div className={facet ? "grid min-w-0 gap-4 sm:grid-cols-2" : "min-w-0"}>
      {panels.map((panel) => {
        const data = chartRows(rows, {
          axis,
          series,
          measure: measure.name,
          categories,
          groups,
          facet,
          panel,
        });
        return (
          <div className={"grid min-w-0 gap-2 " + motion.enter} key={JSON.stringify(panel)}>
            {facet && <p className="text-sm font-medium">{categoryLabel(panel)}</p>}
            <BlockChart
              columns={columns}
              rows={data}
              domain={domain}
              block={{
                type: "chart",
                result: "1",
                category: "category",
                series: seriesColumns.map((column) => ({
                  column: column.name,
                  label: column.label,
                  mark: line ? "line" : "bar",
                })),
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

const datasetCell: typeof formatValue = (cell) => {
  if (cell.type === "category") return categoryLabel(cell.value);
  if (cell.type === "money" && typeof cell.value === "number") return money.format(cell.value);
  return formatValue(cell);
};

export function DatasetAnswer({ result }: { result: OkResult }): ReactElement {
  const [selected, setSelected] = useState("");
  const { sort, onSort } = useTableSort();
  const columns = result.columns.filter((column) => column.name !== "pagador_id");
  const dimensions = columns.filter((column) => !numeric(column)).map((column) => column.name);
  const measures = columns.filter((column) => numeric(column));
  const measure = measures.find((column) => column.name === selected) ?? measures[0]!;
  const rows = localRows(result.rows);
  const period = result.period;
  return (
    <section className="grid min-w-0 grid-cols-1 gap-3">
      <p className="text-caption text-muted-foreground">
        {period.kind === "months" ? period.from + " a " + period.to : "Todos os vencimentos"} ·
        Apenas grupos com movimento. Meses ausentes são omitidos.
      </p>
      {measures.length > 1 ? (
        <div className="overflow-x-auto">
          <SegmentedControl
            aria-label="Medida"
            size="sm"
            value={measure.name}
            onValueChange={(value) => {
              if (value) setSelected(value);
            }}
          >
            {measures.map((column) => (
              <SegmentedControlItem key={column.name} value={column.name}>
                {column.label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
      ) : (
        <strong>{measure.label}</strong>
      )}
      <div key={measure.name + JSON.stringify(rows)} className={motion.enter}>
        <Charts rows={rows} dimensions={dimensions} measure={measure} />
      </div>
      <div key={JSON.stringify([sort, rows])} className={motion.enter}>
        <BlockTable
          onSort={onSort}
          formatCell={datasetCell}
          columns={columns.map((column) =>
            column.name === "ticket" ? { ...column, label: "Ticket" } : column,
          )}
          rows={rows}
          block={{
            type: "table",
            result: "1",
            columns: columns.map((column) => column.name),
            sortBy: sort,
          }}
        />
      </div>
    </section>
  );
}
