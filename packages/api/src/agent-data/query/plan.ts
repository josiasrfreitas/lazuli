import { facts, type Fact } from "../semantic/facts/index.js";
import { canonical, type FactRequest } from "./request.js";
export function selectedFacts(input: FactRequest): Fact[] {
  return facts.filter((fact) => fact.measures.some((item) => input.measures.includes(item.name)));
}
export function supported(input: FactRequest): boolean {
  const selected = [...input.measures, ...input.groupBy];
  if (input.sort && !selected.includes(input.sort.column)) return false;
  if (input.measures.includes("parcela.ticket") && !input.groupBy.includes("mes")) return false;
  const sources = selectedFacts(input);
  if (input.filters.length > 0 && !sources.some((source) => source.name === "parcela"))
    return false;
  return sources.every((source) =>
    input.groupBy.every((key) => source.dimensions.some((item) => item.name === canonical(key))),
  );
}
