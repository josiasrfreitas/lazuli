import { facts, type Fact } from "../semantic/facts/index.js";
import { canonical, type FactRequest } from "./request.js";
export function selectedFacts(input: FactRequest): Fact[] {
  return facts.filter((fact) => fact.measures.some((item) => input.measures.includes(item.name)));
}
export function isSnapshot(source: Fact): boolean {
  return source.name === "aluno" || source.name === "interessado" || source.name === "pendencia";
}
export function supported(input: FactRequest): boolean {
  const selected = [...input.measures, ...input.groupBy];
  if (input.sort && !selected.includes(input.sort.column)) return false;
  const sources = selectedFacts(input);
  if (!matches(input.facts, sources)) return false;
  for (const filter of input.axisFilters ?? []) {
    const axis = canonical(filter.column);
    if (!sources.every((source) => source.dimensions.some((field) => field.name === axis)))
      return false;
    if (axis === "situacao_rematricula" && filter.operator === "eq") return false;
    if (
      filter.operator === "between" &&
      ![
        "mes",
        "ano",
        "dia",
        "semana",
        "data_renovacao",
        "semestre",
        "semestre_turma",
        "semestre_alvo",
      ].includes(axis)
    )
      return false;
  }
  if (input.filters.some((filter) => filter.column === "situacao_rematricula"))
    return (
      sources.length === 1 &&
      sources[0]?.name === "rematricula" &&
      input.filters.length === 1 &&
      supportsGroups(input, sources)
    );
  if (sources.some((source) => isSnapshot(source))) return snapshotSupported(input, sources);
  return eventSupported(input, sources);
}
function eventSupported(input: FactRequest, sources: Fact[]): boolean {
  if (input.filters.length > 0) {
    if (sources.some((source) => source.name === "pagamento"))
      return (
        sources.length === 1 &&
        input.filters.every((filter) => filter.column === "metodo") &&
        supportsGroups(input, sources)
      );
    if (!input.filters.every(isBillingFilter)) return false;
    if (!sources.some((source) => source.name === "parcela")) return false;
    // A scalar aggregate always produces a row, even if no charge matches the predicate.
    if (sources.length > 1 && input.groupBy.length === 0) return false;
  }
  return supportsGroups(input, sources);
}
function snapshotSupported(input: FactRequest, sources: Fact[]): boolean {
  return (
    !input.period &&
    sources.length === 1 &&
    snapshotFilters(input, sources[0]!) &&
    supportsGroups(input, sources)
  );
}
function supportsGroups(input: FactRequest, sources: Fact[]): boolean {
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

function isBillingFilter(filter: FactRequest["filters"][number]): boolean {
  return (
    filter.column === "tipo_cobranca" || filter.column === "pagador" || filter.column === "situacao"
  );
}
function snapshotFilters(input: FactRequest, fact: Fact): boolean {
  if (fact.name !== "pendencia") return input.filters.length === 0;
  return (
    !input.filters.some((filter) => isBillingFilter(filter) || filter.column === "metodo") &&
    input.form !== "line" &&
    input.form !== "cohort"
  );
}
