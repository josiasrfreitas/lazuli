import type { RouterOutputs } from "@lazuli/api";

export type StudentPeriod = RouterOutputs["finance"]["studentPeriods"][number];
export type PeriodContract = StudentPeriod["contracts"][number];

/** The URL value that shows every contract at once, as the tab did before periods. */
export const ALL_PERIODS = "todos";

export type PeriodSelection = {
  /** Null when every contract is shown. */
  period: StudentPeriod | null;
  /** The contract whose charges and actions are shown; null when the period has none. */
  contract: PeriodContract | null;
};

const STATUS_ORDER: readonly PeriodContract["status"][] = [
  "CURRENT",
  "UPCOMING",
  "ENDED",
  "TERMINATED",
  "PAUSED",
];

/**
 * The period named in the URL when it exists; otherwise today's period, else the latest one.
 * Inside a period, the contract named in the URL, else the one in force, else the newest.
 */
export function selectPeriod(
  periods: readonly StudentPeriod[],
  wanted: { period: string | null; contract: string | null },
): PeriodSelection {
  if (wanted.period === ALL_PERIODS || periods.length === 0)
    return { period: null, contract: null };
  const period =
    periods.find((row) => row.key === wanted.period) ??
    periods.find((row) => row.current) ??
    periods.at(-1) ??
    null;
  if (!period) return { period: null, contract: null };
  const contract =
    period.contracts.find((row) => row.id === wanted.contract) ??
    period.contracts.toSorted(
      (left, right) =>
        STATUS_ORDER.indexOf(left.status) - STATUS_ORDER.indexOf(right.status) ||
        right.startsOn.localeCompare(left.startsOn),
    )[0] ??
    null;
  return { period, contract };
}
