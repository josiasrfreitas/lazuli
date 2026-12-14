/*
 * The age bands as a category read in their natural order. The server sorts its groups by label,
 * which puts "12 a 17 anos" before "Até 11 anos"; the cards reorder them here. A label outside the
 * known bands keeps its place after them, with "Idade não informada" always last.
 */

const AGE_ORDER: readonly string[] = ["Até 11 anos", "12 a 17 anos", "18 anos ou mais"];
const UNKNOWN_AGE = "Idade não informada";

function rank(label: string): number {
  if (label === UNKNOWN_AGE) return AGE_ORDER.length + 1;
  const index = AGE_ORDER.indexOf(label);
  return index === -1 ? AGE_ORDER.length : index;
}

/** The groups in natural age order; the sort is stable for labels of the same rank. */
export function inAgeOrder<Group extends { label: string }>(groups: readonly Group[]): Group[] {
  return groups.toSorted((first, second) => rank(first.label) - rank(second.label));
}
