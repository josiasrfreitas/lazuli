import type { RouterOutputs } from "@lazuli/api";
import { formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { StudentContract } from "./student-contracts-model";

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

const CLOSED: Partial<Record<StudentContract["status"], string>> = {
  COMPLETED: copyPt.contractStatusCompleted,
  TERMINATED: copyPt.contractStatusTerminated,
  PAUSED: copyPt.contractStatusPaused,
};

/**
 * The contract behind each order (and behind each contract id), terminated ones included, for a
 * list that spans contracts.
 */
export function termsById(contracts: readonly StudentContract[]): ReadonlyMap<string, string> {
  return new Map(
    contracts.flatMap((contract) => {
      const term = contractTerm(contract);
      if (!term) return [];
      const closed = CLOSED[contract.status];
      const label = closed ? `${term} · ${closed}` : term;
      return [contract.id, ...contract.orderIds].map((id) => [id, label] as const);
    }),
  );
}
