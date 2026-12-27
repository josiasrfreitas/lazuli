type Term = { id: string; start: string; end: string };
type ClassStay = { id: string; from: string; to: string };

/**
 * Which contracts a class belongs to when nobody linked them. Nothing is guessed: contracts at the
 * same time leave the class without a link, and the reason says so.
 */
export type ClassLink = {
  stayId: string;
  contractIds: string[];
  reason: "IN_TERM" | "NO_CONTRACT" | "SIMULTANEOUS_CONTRACTS";
};

const overlap = (left: Omit<Term, "id">, right: Omit<Term, "id">): boolean =>
  left.start <= right.end && left.end >= right.start;

/** A class that runs through a renewal belongs to both contracts, one after the other. */
export function linkClasses(input: {
  contracts: readonly Term[];
  stays: readonly ClassStay[];
}): ClassLink[] {
  return input.stays.map((stay): ClassLink => {
    const found = input.contracts
      .filter((contract) => overlap(contract, { start: stay.from, end: stay.to }))
      .toSorted((left, right) => left.start.localeCompare(right.start));
    if (found.length === 0) return { stayId: stay.id, contractIds: [], reason: "NO_CONTRACT" };
    const simultaneous = found.some((contract, index) => {
      const next = found[index + 1];
      return next !== undefined && overlap(contract, next);
    });
    if (simultaneous) return { stayId: stay.id, contractIds: [], reason: "SIMULTANEOUS_CONTRACTS" };
    return { stayId: stay.id, contractIds: found.map(({ id }) => id), reason: "IN_TERM" };
  });
}
