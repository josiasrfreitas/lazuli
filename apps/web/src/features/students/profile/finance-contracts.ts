import type { RouterOutputs } from "@lazuli/api";
import { formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";

type Summary = RouterOutputs["finance"]["studentSummary"];

/** The contracts in force today, or the latest one when none is. */
export function visibleFinanceContracts(summary: Summary): Summary["contracts"] {
  const current = summary.contracts.filter(
    (row) =>
      row.startsOn && row.endsOn && row.startsOn <= summary.asOf && row.endsOn >= summary.asOf,
  );
  return current.length > 0 ? current : summary.contracts.slice(0, 1);
}

/** "10/06/2025 – 09/06/2026": tells contracts apart where their charges share a list. */
export function contractTerm({ startsOn, endsOn }: Summary["contracts"][number]): string | null {
  if (!startsOn || !endsOn) return null;
  return formatMessage(
    copyPt.formatDateRange,
    formatDateOnlyBR(startsOn),
    formatDateOnlyBR(endsOn),
  );
}

/** The term of the contract behind each order, for a list that spans contracts. */
export function termsByOrder(summary: Summary): ReadonlyMap<string, string> {
  return new Map(
    summary.contracts.flatMap((contract) => {
      const term = contractTerm(contract);
      return term ? contract.schedules.map((order) => [order.id, term] as const) : [];
    }),
  );
}
