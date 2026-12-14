"use client";
import { useState, type ReactElement } from "react";
import { BlockChart } from "../catalog-blocks/block-chart";
import { BlockTable } from "../catalog-blocks/block-table";
import { formatValue } from "../catalog-blocks/format";
import type { TableBlock } from "../catalog-blocks/spec";
import motion from "../chat-elements/motion.module.css";
import { formatMeasure, formatCellValue, validForms, type Form, type Result } from "./contract";
import { categoryLabel, type Category, amount, column, histogram, matrix, values } from "./matrix";
import { Cohort, Funnel, ScatterPlot } from "./special";

function Data({ result }: { result: Result }): ReactElement {
  const [sort, setSort] = useState<TableBlock["sortBy"]>();
  const columns = [...result.dimensions, ...result.measures].map((field) => column(field));
  return (
    <BlockTable
      columns={columns}
      rows={result.rows}
      block={{
        type: "table",
        result: "local",
        columns: columns.map((field) => field.name),
        sortBy: sort,
      }}
      formatCell={(cell, name) => {
        const measure = result.measures.find((series) => series.name === name);
        if (cell.type === "category") return categoryLabel(cell.value);
        return measure && typeof cell.value === "number"
          ? formatCellValue(cell.value, measure.unit)
          : formatValue(cell);
      }}
      onSort={(name) =>
        setSort({
          column: name,
          direction: sort?.column === name && sort.direction === "asc" ? "desc" : "asc",
        })
      }
    />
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

function displayData(result: Result, form: Form): Result {
  if (form === "pivot") return matrix(result);
  if (form === "histogram") return histogram(result);
  return result;
}
export function Answer({ result, form }: { result: Result; form?: Form }): ReactElement {
  const options = validForms(result);
  const requested = form ?? options[0]!;
  const selected =
    options.includes(requested) &&
    result.rows.length > 0 &&
    !(requested === "number" && result.rows.length !== 1)
      ? requested
      : "table";
  const data = displayData(result, selected);
  return (
    <section data-form={selected} className="grid min-w-0 grid-cols-1 gap-3">
      <div key={JSON.stringify([selected, data])} className={motion.enter}>
        {selected === "table" || selected === "pivot" ? (
          <Data result={data} />
        ) : (
          <Visual form={selected} result={data} />
        )}
      </div>
      {selected !== "table" && selected !== "pivot" && (
        <details>
          <summary className="cursor-pointer text-caption font-medium">Ver dados em tabela</summary>
          <Data result={data} />
        </details>
      )}
    </section>
  );
}
