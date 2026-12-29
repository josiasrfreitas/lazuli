"use client";

import type { ReactElement } from "react";

import copyPt from "../../i18n/pt";
import { Donut, type Figures } from "../analytics/blocks/charts/donut";
import type { ChartModel } from "./chart-model";
import { formatAmount } from "./columns";

/** What the legend writes of each part; a measure in percent is its own share already. */
function figuresOf({ style, kind, totals }: ChartModel): Figures {
  const { labels } = style;
  if (kind === "percent" || !totals) return { shares: false, total: true };
  return { shares: labels !== "value", values: labels !== "percent", total: true };
}

/** The parts of one total, as a ring or a pie: the Analytics ring fed by a result. */
export function PartsChart({ model, title }: { model: ChartModel; title: string }): ReactElement {
  const { rows, pointColors, style, kind, form } = model;
  const values = rows.map((row) => (typeof row.value === "number" ? row.value : 0));
  const whole = values.every((value) => Number.isInteger(value));
  return (
    <Donut
      // A count stays whole while it counts up.
      format={(value) => formatAmount({ value: whole ? Math.round(value) : value, type: kind })}
      figures={figuresOf(model)}
      hole={form === "ring"}
      label={title}
      legend={style.legend === "auto"}
      readable
      size="answer"
      slices={rows.map((row, index) => ({
        // Two people may share a name.
        key: `${String(index)}-${row.category}`,
        label: row.category,
        value: values[index] ?? 0,
        color: pointColors[index] ?? "var(--chart-1)",
      }))}
      total={model.totals?.get("value") ?? values.reduce((sum, value) => sum + value, 0)}
      unit={copyPt.total}
    />
  );
}
