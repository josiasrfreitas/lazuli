"use client";
import type { ReactElement } from "react";
import { BlockChart } from "../catalog-blocks/block-chart";
import { BlockTable, useTableSort } from "../catalog-blocks/block-table";
import { compactMonth, isMonth, formatValue } from "../catalog-blocks/format";
import { categoryLabel } from "../catalog-blocks/chart-rows";
import motion from "../chat-elements/motion.module.css";
import { formatMeasure, formatCellValue, validForms, type Form, type Result } from "./contract";
import { type Category, amount, column, histogram, matrix, values } from "./matrix";
import { Cohort, Funnel, ScatterPlot } from "./special";

import { groupAxis, observed, preferredForm, scatterPoints } from "./presentation";
import styles from "./answer.module.css";
const MAX_NARROW_COLUMNS = 3;
function Data({
  result,
  bars = false,
  title,
}: {
  result: Result;
  bars?: boolean;
  title?: string;
}): ReactElement {
  const { sort, onSort } = useTableSort();
  const columns = [...result.dimensions, ...result.measures].map((field) => column(field));
  const maxima = bars
    ? result.measures.map((field) =>
        Math.max(
          field.unit === "ratio" ? 1 : 0,
          ...result.rows.map((row) => Math.abs(amount(row, field) ?? 0)),
        ),
      )
    : [];
  return (
    <>
      {" "}
      {columns.length > MAX_NARROW_COLUMNS && (
        <p className="text-muted-foreground sm:hidden">Deslize para ver as colunas →</p>
      )}
      <BlockTable
        notes={Object.fromEntries(result.measures.map((field) => [field.name, field.note]))}
        columns={columns}
        rows={result.rows}
        block={{
          type: "table",
          ...(title ? { title } : {}),
          result: "local",
          columns: columns.map((field) => field.name),
          sortBy: sort,
        }}
        formatCell={(cell, name) => {
          if (name === "mes" && isMonth(cell.value)) return compactMonth(cell.value);
          const measure = result.measures.find((series) => series.name === name);
          if (cell.type === "category") return categoryLabel(cell.value);
          if (!measure || typeof cell.value !== "number") return formatValue(cell);
          const value = formatCellValue(cell.value, measure.unit);
          const maximum = maxima[result.measures.indexOf(measure)];
          if (!maximum) return value;
          return (
            <>
              {value}
              <svg aria-hidden="true" width="100%" height="4">
                <rect
                  x="0"
                  width={(Math.abs(cell.value) / maximum) * PERCENT + "%"}
                  height="4"
                  rx="2"
                  fill={measure === result.measures[0] ? "var(--chart-1)" : "var(--chart-2)"}
                />
              </svg>
            </>
          );
        }}
        onSort={onSort}
      />
    </>
  );
}

const PERCENT = 100;
function Plot({
  result,
  form,
  panel,
}: {
  result: Result;
  form: Form;
  panel?: Category;
}): ReactElement {
  const grid = matrix(result, panel);
  const axis = grid.dimensions[0]!;
  const measure = result.measures[0]!;
  const scale = measure.unit === "ratio" ? PERCENT : 1;
  const rows = grid.rows.map((row) => {
    const point = { ...row };
    for (const series of grid.measures) {
      const value = amount(row, series);
      point[series.name] = value === null ? null : value * scale;
    }
    return point;
  });
  const domain: [number, number] = [0, 0];
  for (const row of result.rows) {
    const value = (amount(row, measure) ?? 0) * scale;
    domain[0] = Math.min(domain[0], value);
    domain[1] = Math.max(domain[1], value);
  }
  return (
    <BlockChart
      discrete={axis.kind === "time"}
      columns={[axis, ...grid.measures].map((field) => column(field))}
      rows={rows}
      {...(panel !== undefined && domain[0] !== domain[1] ? { domain, size: "sm" as const } : {})}
      block={{
        type: "chart",
        result: "local",
        category: axis.name,
        layout: form === "stacked" ? "stacked" : "grouped",
        series: grid.measures.map((series) => ({
          column: series.name,
          label: series.label,
          mark: axis.kind === "time" ? "line" : "bar",
        })),
      }}
    />
  );
}

function Visual({ result, form }: { result: Result; form: Form }): ReactElement {
  switch (form) {
    case "number": {
      const unit = result.measures[0]!.unit;
      return (
        <div>
          <strong className="font-display text-display tabular-nums">
            {formatMeasure(amount(result.rows[0]!, result.measures[0]!), unit)}
          </strong>
          {result.comparison && (
            <p className="text-muted-foreground">
              {result.comparison.label} · {formatMeasure(result.comparison.value, unit)}
            </p>
          )}
        </div>
      );
    }
    case "cohort": {
      return <Cohort result={result} />;
    }
    case "scatter": {
      return <ScatterPlot result={result} />;
    }
    case "funnel": {
      return <Funnel result={result} />;
    }
    case "multiples": {
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          {values(result, result.dimensions.at(-1)!).map((panel) => (
            <div key={JSON.stringify(panel)} className="min-w-0">
              <strong>{categoryLabel(panel)}</strong>
              <Plot result={result} form={form} panel={panel} />
            </div>
          ))}
        </div>
      );
    }
    default: {
      return <Plot result={result} form={form} />;
    }
  }
}

function SummaryTable({ data }: { data: Result }): ReactElement {
  const row = data.rows[0]!;
  return (
    <>
      <dl className="divide-y divide-border rounded-lg bg-card px-3 sm:hidden">
        {data.measures.map((field) => {
          const value = amount(row, field);
          return (
            <div key={field.name} className="grid grid-cols-[1fr_auto] items-baseline gap-x-2 py-2">
              <dt className="font-medium">{field.label}</dt>
              <dd className="text-right tabular-nums">
                {value === null ? "—" : formatCellValue(value, field.unit)}
              </dd>
              {field.note && (
                <dd className="col-span-2 text-caption text-muted-foreground">{field.note}</dd>
              )}
            </div>
          );
        })}
      </dl>
      <div className="hidden sm:block">
        <Data result={data} />
      </div>
    </>
  );
}
function Presentation({ data, selected }: { data: Result; selected: Form }): ReactElement {
  if (
    selected === "table" &&
    data.rows.length === 1 &&
    data.dimensions.length === 0 &&
    data.measures.some((field) => field.note)
  )
    return <SummaryTable data={data} />;
  if (selected === "table")
    return <Data result={data} bars={validForms(data).includes("scatter")} />;
  if (selected !== "pivot") return <Visual result={data} form={selected} />;
  const source = data;
  const group = groupAxis(source);
  if (!group) return <Data result={observed(matrix(source))} />;
  return (
    <>
      {values(source, group)
        .filter((label) => source.rows.some((row) => (row[group.name] ?? null) === label))
        .map((label) => (
          <section key={JSON.stringify(label)} className="mb-3">
            <h4 className="mb-1 font-semibold">
              {group.label} · {categoryLabel(label)}
            </h4>
            <Data
              title={group.label + " · " + categoryLabel(label)}
              result={{
                ...source,
                dimensions: source.dimensions.filter((field) => field !== group),
                rows: source.rows.filter((row) => (row[group.name] ?? null) === label),
              }}
            />
          </section>
        ))}
    </>
  );
}
function selectedForm(result: Result, form: Form | undefined): Form {
  const options = validForms(result);
  const requested = form ?? preferredForm(result);
  return options.includes(requested) &&
    (requested !== "scatter" || scatterPoints(result).length >= 2) &&
    result.rows.length > 0 &&
    !(requested === "number" && result.rows.length !== 1)
    ? requested
    : "table";
}
export function Answer({ result, form }: { result: Result; form?: Form }): ReactElement {
  const selected = selectedForm(result, form);
  const source = observed(result);
  const data = selected === "histogram" ? histogram(result) : result;
  const displayed = ["pivot", "table"].includes(selected) ? source : data;
  return (
    <section data-form={selected} className={`grid min-w-0 grid-cols-1 gap-3 ${styles.answer}`}>
      <div key={JSON.stringify([selected, data])} className={motion.enter}>
        <Presentation data={displayed} selected={selected} />
      </div>
      {selected !== "table" && (
        <details>
          <summary className="cursor-pointer text-caption font-medium">Ver dados em tabela</summary>
          <Data result={selected === "histogram" ? data : source} />
        </details>
      )}
    </section>
  );
}
