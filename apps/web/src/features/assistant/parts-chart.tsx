"use client";

import type { ReactElement } from "react";

import copyPt from "../../i18n/pt";
import { Donut } from "../analytics/blocks/charts/donut";
import { orderRows } from "../inicio/answer/chart-rules";
import { makesWhole } from "./chart-form";
import { colorsFor, type ChartModel } from "./chart-model";
import { formatAmount } from "./columns";

/** The parts of one total, as a ring or a pie: the Analytics ring fed by a result. */
export function PartsChart({ model, title }: { model: ChartModel; title: string }): ReactElement {
  const rows = orderRows(model.rows, {
    category: "category",
    measure: "value",
    bars: true,
    series: 1,
  });
  const labels = rows.map((row) => String(row.category));
  const values = rows.map((row) => (typeof row.value === "number" ? row.value : 0));
  const colors = colorsFor(labels);
  const total = values.reduce((sum, value) => sum + value, 0);
  const percent = model.kind === "percent";
  const whole = values.every((value) => Number.isInteger(value));
  return (
    <Donut
      // A count stays whole while it counts up.
      format={(value) =>
        formatAmount({ value: whole ? Math.round(value) : value, type: model.kind })
      }
      figures={{ shares: !percent, total: !percent || makesWhole(values) }}
      hole={model.form === "ring"}
      label={title}
      readable
      size="answer"
      slices={labels.map((label, index) => ({
        // Two people may share a name.
        key: `${String(index)}-${label}`,
        label,
        value: values[index] ?? 0,
        color: colors[index] ?? "var(--chart-1)",
      }))}
      total={total}
      unit={copyPt.total}
    />
  );
}
