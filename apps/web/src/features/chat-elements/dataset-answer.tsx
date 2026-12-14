"use client";
import { useState, type ReactElement } from "react";
import { BlockChart } from "../catalog-blocks/block-chart";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui/components/segmented-control";
import { BlockTable } from "../catalog-blocks/block-table";
import { formatValue } from "../catalog-blocks/format";
import type { OkResult, Row, ResultColumn, TableBlock } from "../catalog-blocks/spec";
import motion from "./motion.module.css";

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const labels: Record<string, string> = {
  PAID: "Paga",
  OVERDUE: "Vencida",
  UPCOMING: "A vencer",
  DUE_THIS_MONTH: "Neste mês",
  TUITION: "Mensalidade",
  MATERIAL: "Material",
  ENROLLMENT_FEE: "Matrícula",
  OTHER: "Outro",
};
const MAX_AXES = 3;
const MAX_PANELS = 12;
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

function localRows(rows: Row[]): Row[] {
  const names = new Map<string, Set<string>>();
  for (const row of rows) {
    const name = String(row.pagador);
    const ids = names.get(name) ?? new Set<string>();
    ids.add(String(row.pagador_id));
    names.set(name, ids);
  }
  return rows.map((row) => {
    const result = { ...row };
    for (const key of ["situacao", "tipo_cobranca"])
      if (typeof row[key] === "string") result[key] = labels[row[key]] ?? row[key];
    const name = String(row.pagador);
    const ids = names.get(name)!;
    if (ids.size > 1)
      result.pagador =
        name + " · " + String([...ids].toSorted().indexOf(String(row.pagador_id)) + 1);
    return result;
  });
}
function values(rows: Row[], key?: string): string[] {
  return key
    ? [...new Set(rows.map((row) => String(row[key])))].toSorted((left, right) =>
        left.localeCompare(right, "pt-BR"),
      )
    : [""];
}
type Panel = {
  axis: string;
  series?: string | undefined;
  measure: string;
  categories: string[];
  groups: string[];
};
export function chartRows(rows: Row[], panel: Panel): Record<string, string | number>[] {
  return panel.categories.map((category) => {
    const point: Record<string, string | number> = { category };
    for (const row of rows) {
      if (String(row[panel.axis]) !== category) continue;
      const index = panel.series ? panel.groups.indexOf(String(row[panel.series])) : 0;
      point["v" + index] = Number(row[panel.measure]);
    }
    return point;
  });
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
  const line = axis === "mes" && continuous(categories);
  const seriesColumns = groups.map((name, index) => ({
    ...measure,
    name: "v" + index,
    label: name || measure.label,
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
        const data = chartRows(
          rows.filter((row) => !facet || String(row[facet]) === panel),
          { axis, series, measure: measure.name, categories, groups },
        );
        return (
          <div className={"grid min-w-0 gap-2 " + motion.enter} key={panel}>
            {panel && <p className="text-sm font-medium">{panel}</p>}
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

const datasetCell: typeof formatValue = (cell) =>
  cell.type === "money" && typeof cell.value === "number"
    ? money.format(cell.value)
    : formatValue(cell);

export function DatasetAnswer({ result }: { result: OkResult }): ReactElement {
  const [selected, setSelected] = useState("");
  const [sort, setSort] = useState<TableBlock["sortBy"]>();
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
          onSort={(column) =>
            setSort({
              column,
              direction: sort?.column === column && sort.direction === "asc" ? "desc" : "asc",
            })
          }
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
