import { permittedQueues, pendingLabels } from "../../dashboard/index.js";
import type { JsonValue } from "../../catalog/definition.js";
import { missingCapability, type CatalogSession } from "../../catalog/run.js";
import { schema, canonical, type FactRequest } from "../query/request.js";
import { supported } from "../query/plan.js";
import { calculations } from "../query/calculations.js";
import { dimensions, type FactDimension } from "../semantic/dimensions.js";
import { measures } from "../semantic/facts/index.js";

const contracts = "contracts-receivables";
type Requirement = (typeof measures)[number]["requires"] | FactDimension["requires"];
export function classes(request: FactRequest): Requirement[] {
  const individual =
    request.groupBy.includes("pagador") &&
    !request.expressions &&
    request.groupBy.every((name) =>
      ["pagador", "mes", "ano", "situacao", "tipo_cobranca"].includes(canonical(name)),
    );
  const requiredClasses: Requirement[] = request.measures.map((name) => {
    const required = measures.find((metric) => metric.name === name)!.requires;
    return required === contracts && name.startsWith("parcela.") && !individual
      ? "revenue-totals"
      : required;
  });
  // A supported sort must already be a selected measure or grouping.
  const columns = new Set<string>([
    ...request.groupBy.map(canonical),
    ...request.filters.map((filter) => filter.column),
  ]);
  for (const axis of dimensions) {
    if (
      columns.has(axis.name) &&
      axis.requires !== "administrative" &&
      !requiredClasses.includes(axis.requires)
    )
      requiredClasses.push(axis.requires);
  }
  return requiredClasses;
}
export function validateFacts(
  identity: Pick<CatalogSession, "staffUser" | "client">,
  input: JsonValue,
): FactRequest | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success || !identity.staffUser?.isEnabled || !supported(parsed.data)) return null;
  const allowed = permittedQueues({ ...identity.staffUser, client: identity.client });
  if (
    parsed.data.filters.some(
      (filter) =>
        filter.column === "grupo" && !allowed.some((key) => pendingLabels[key] === filter.value),
    )
  )
    return null;
  const required = classes(parsed.data).filter((column) => column !== "administrative");
  if (required.includes("revenue-totals")) required.push(contracts);
  if (missingCapability(identity, required) || !calculations(parsed.data)) return null;
  return parsed.data;
}
