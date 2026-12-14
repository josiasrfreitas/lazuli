import { monthRange } from "@lazuli/validators";
import { rejection } from "../../catalog/rejection.js";
import type { JsonValue } from "../../catalog/definition.js";
import { available } from "../discovery/model-index.js";
import { pathsFor } from "../semantic/relationships.js";
import type { StaffUser } from "../../trpc/context.js";
import { isSnapshot } from "../query/plan.js";

export function explain(access: StaffUser, input: JsonValue): ReturnType<typeof rejection> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return rejection("invalid");
  const { fields, sources } = available(access);
  if (!access.isEnabled || fields.length === 0) return rejection("not_permitted");
  const { measures, groupBy, period } = input;
  if (!Array.isArray(measures) || !Array.isArray(groupBy)) return rejection("invalid");
  return explainAxes({ fields, sources }, { measures, groupBy, period });
}
function explainAxes(
  { fields, sources }: Pick<ReturnType<typeof available>, "fields" | "sources">,
  {
    measures,
    groupBy,
    period,
  }: { measures: JsonValue[]; groupBy: JsonValue[]; period: JsonValue | undefined },
): ReturnType<typeof rejection> {
  if (measures.includes("ticket") && !groupBy.includes("mes"))
    return rejection("measure_needs_axis");
  if (measures.some((name) => !fields.some((field) => field.name === name)))
    return rejection("not_permitted");
  const selected = sources.filter((source) =>
    source.measures.some((metric) => measures.includes(metric.name)),
  );
  if (
    period !== undefined &&
    (!monthRange.safeParse(period).success || selected.some((source) => isSnapshot(source)))
  )
    return rejection("invalid_period");
  const axes: string[] = (selected[0]?.dimensions ?? [])
    .map((axis) => axis.name)
    .filter((name) =>
      selected.every((source) => source.dimensions.some((axis) => axis.name === name)),
    );
  axes.push(...pathsFor(axes));
  if (
    groupBy.some(
      (name) =>
        typeof name !== "string" || !axes.includes(name === "origem" ? "tipo_cobranca" : name),
    )
  )
    return rejection("unknown_axis", axes);
  return rejection("not_permitted");
}
