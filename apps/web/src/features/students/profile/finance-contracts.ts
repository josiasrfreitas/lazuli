import type { RouterOutputs } from "@lazuli/api";

type Summary = RouterOutputs["finance"]["studentSummary"];

/** The contracts in force today, or the latest one when none is. */
export function visibleFinanceContracts(summary: Summary): Summary["contracts"] {
  const current = summary.contracts.filter(
    (row) =>
      row.startsOn && row.endsOn && row.startsOn <= summary.asOf && row.endsOn >= summary.asOf,
  );
  return current.length > 0 ? current : summary.contracts.slice(0, 1);
}
