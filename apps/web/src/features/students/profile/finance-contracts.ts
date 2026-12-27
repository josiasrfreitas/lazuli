import type { RouterOutputs } from "@lazuli/api";
import { formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { StudentPeriod } from "./student-periods-model";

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
export function contractTerm({
  startsOn,
  endsOn,
}: {
  startsOn: string | null;
  endsOn: string | null;
}): string | null {
  if (!startsOn || !endsOn) return null;
  return formatMessage(
    copyPt.formatDateRange,
    formatDateOnlyBR(startsOn),
    formatDateOnlyBR(endsOn),
  );
}

/**
 * The contract behind each order (and behind each contract id), terminated ones included, for a
 * list that spans contracts.
 */
export function termsById(periods: readonly StudentPeriod[]): ReadonlyMap<string, string> {
  return new Map(
    periods
      .flatMap((period) => period.contracts)
      .flatMap((contract) => {
        const term = contractTerm(contract);
        if (!term) return [];
        const label =
          contract.status === "TERMINATED" ? `${term} · ${copyPt.contractStatusTerminated}` : term;
        return [contract.id, ...contract.orderIds].map((id) => [id, label] as const);
      }),
  );
}
