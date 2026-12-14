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
  if (!matches(input.facts, sources)) return false;
  if (!compatible(input, sources)) return false;
  return sources.every((source) =>
    input.groupBy.every((key) => source.dimensions.some((item) => item.name === canonical(key))),
  );
}
function matches(names: FactRequest["facts"], sources: Fact[]): boolean {
  return (
    !names ||
    (names.length === sources.length && sources.every((source) => names.includes(source.name)))
  );
}

function compatible(input: FactRequest, sources: Fact[]): boolean {
  const pending = sources.some((source) => source.name === "pendencia");
  if (input.filters.some((field) => pending === ["pagador", "situacao"].includes(field.column)))
    return false;
  if (pending)
    return sources.length === 1 && !input.period && !["line", "cohort"].includes(input.form ?? "");
  if (input.filters.length === 0) return true;
  // Billing filters need matching charge tuples.
  return (
    sources.some((source) => source.name === "parcela") &&
    (sources.length === 1 || input.groupBy.length > 0)
  );
}
