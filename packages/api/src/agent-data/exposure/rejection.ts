import { MAX_DIMENSIONS, MAX_GROUPS } from "../../catalog/datasets/receivables.js";
import { validateFacts } from "./access.js";
import { measures as knownMeasures } from "../semantic/facts/index.js";
import { monthRange } from "@lazuli/validators";
import { rejection } from "../../catalog/rejection.js";
import type { JsonValue } from "../../catalog/definition.js";
import { available } from "../discovery/model-index.js";
import { pathsFor } from "../semantic/relationships.js";
import type { StaffUser } from "../../trpc/context.js";
import { isSnapshot } from "../query/plan.js";

export function explain(access: StaffUser, input: JsonValue): ReturnType<typeof rejection> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return rejection("invalid");
  const visible = available(access);
  if (!access.isEnabled || visible.fields.length === 0) return rejection("not_permitted");
  const { measures, groupBy, period } = input;
  if (!Array.isArray(measures) || !Array.isArray(groupBy)) return rejection("invalid");
  const issue = explainSelection(visible, { ...input, measures, groupBy });
  return issue ?? explainAxes(visible, { measures, groupBy, period });
}

function explainSelection(
  visible: ReturnType<typeof available>,
  input: Record<string, JsonValue> & { measures: JsonValue[]; groupBy: JsonValue[] },
): ReturnType<typeof rejection> | undefined {
  if (
    input.measures.some(
      (name) =>
        knownMeasures.some((field) => field.name === name) &&
        !visible.fields.some((field) => field.name === name),
    )
  )
    return rejection("not_permitted");
  const facts = input.facts;
  if (
    Array.isArray(facts) &&
    facts.some((name) => !visible.sources.some((source) => source.name === name))
  )
    return rejection("not_permitted");
  if (
    input.groupBy.length > MAX_DIMENSIONS ||
    (typeof input.limit === "number" && input.limit > MAX_GROUPS)
  )
    return rejection("group_limit");
  if (
    Array.isArray(facts) &&
    input.measures.some(
      (name) =>
        !visible.sources.some(
          (source) =>
            facts.includes(source.name) && source.measures.some((metric) => metric.name === name),
        ),
    )
  )
    return rejection("invalid_measure");
  return undefined;
}
function explainAxes(
  { fields, sources, axes: allowed }: ReturnType<typeof available>,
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
    .filter(
      (name) =>
        allowed.some((axis) => axis.name === name) &&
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

// Check the same grants and filter rules even when the original schema failed.
// The probe never executes and never substitutes for validation of the next request.
export function canReformulate(access: StaffUser, input: JsonValue): boolean {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const { measures, groupBy, filters } = input;
  if (!Array.isArray(measures) || !Array.isArray(groupBy)) return false;
  const payerAxes = new Set(["pagador", "pagador_contrato", ...pathsFor(["pagador_contrato"])]);
  const probe = {
    dataset: "recebiveis",
    measures: measures.map((name) => (name === "ticket" ? "parcela.ticket" : name)),
    groupBy: groupBy.filter((name) => typeof name === "string" && payerAxes.has(name)),
    ...(filters === undefined ? {} : { filters }),
  };
  const parsed = validateFacts({ staffUser: access, client: "chat" }, probe);
  return !!parsed && parsed.filters.every((filter) => filter.column !== "pagador");
}
