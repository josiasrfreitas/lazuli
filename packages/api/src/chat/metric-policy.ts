import { measures } from "../agent-data/index.js";
import { CATALOG_ITEMS } from "../catalog/registry.js";
import type { Evidence } from "./evidence.js";

type Field = Evidence["fields"][number];
export function additive(item: Evidence, field: Field): boolean {
  if (field.additive !== undefined) return field.additive;
  const request = item.request;
  if (request.dataset === "fixed")
    return (
      CATALOG_ITEMS.find((entry) => entry.key === request.key)?.measures[field.name]?.additive ===
      true
    );
  const metric = measures.find((entry) => entry.name === field.name);
  return metric?.aggregation === "sum" || metric?.aggregation === "count";
}
export function population(item: Evidence, field: Field): string {
  if (field.population) return field.population;
  const { name } = field;
  if (item.request.dataset === "fixed") {
    if (item.request.key === "receita_mensal") {
      if (name === "recebido") return "pagamento";
      return name === "recebido_pct" ? "taxa" : "parcela";
    }
    return item.request.key + "." + name;
  }
  if (!additive(item, field)) return name;
  return name.split(".")[0]!;
}
