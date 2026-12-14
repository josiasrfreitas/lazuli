import type { JsonValue } from "../../catalog/definition.js";
import { missingCapability, type CatalogSession } from "../../catalog/run.js";
import { schema, canonical, type FactRequest } from "../query/request.js";
import { supported, selectedFacts, isSnapshot } from "../query/plan.js";
export function validateFacts(
  identity: Pick<CatalogSession, "staffUser" | "client">,
  input: JsonValue,
): FactRequest | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success || !supported(parsed.data) || !identity.staffUser?.isEnabled) return null;
  const request = parsed.data;
  const snapshots = selectedFacts(request).every((source) => isSnapshot(source));
  const restricted =
    request.groupBy.includes("pagador") &&
    request.groupBy.every((name) =>
      ["pagador", "mes", "ano", "situacao", "tipo_cobranca"].includes(canonical(name)),
    ) &&
    request.measures.every((name) => name === "parcela.saldo" || name === "parcela.parcelas");
  if (missingCapability(identity, snapshots ? [] : billingCapabilities(restricted))) return null;
  return request;
}

function billingCapabilities(restricted: boolean): ("contracts-receivables" | "revenue-totals")[] {
  return restricted ? ["contracts-receivables"] : ["contracts-receivables", "revenue-totals"];
}
