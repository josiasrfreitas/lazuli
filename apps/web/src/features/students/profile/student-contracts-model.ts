import type { RouterOutputs } from "@lazuli/api";

type Period = RouterOutputs["finance"]["studentPeriods"][number];
type PeriodContract = Period["contracts"][number];
/** One contract of the student, with the classes of the periods it covers. */
export type StudentContract = PeriodContract & { classes: string[] };

/** The URL value that shows the charges of every contract, and the ones without any. */
export const ALL_CONTRACTS = "todos";

export type ContractSelection = {
  /** Whose charges the table shows; null shows every charge of the student. */
  chosen: StudentContract | null;
  /** The contract "Editar contrato" opens: the chosen one, else the one in force, else the newest. */
  focus: StudentContract | null;
};

const STATUS_ORDER: readonly PeriodContract["status"][] = [
  "CURRENT",
  "UPCOMING",
  "ENDED",
  "COMPLETED",
  "TERMINATED",
  "PAUSED",
];

/** A contract belongs to every period it overlaps; the list names each one once, newest first. */
export function studentContracts(periods: readonly Period[]): StudentContract[] {
  const contracts = new Map<string, StudentContract>();
  for (const { classes, contracts: rows } of periods)
    for (const row of rows) {
      const names = classes.map(({ className, stage }) =>
        stage ? `${className} · ${stage}` : className,
      );
      const known = contracts.get(row.id)?.classes ?? [];
      contracts.set(row.id, { ...row, classes: [...new Set([...known, ...names])] });
    }
  return [...contracts.values()].toSorted((left, right) =>
    right.startsOn.localeCompare(left.startsOn),
  );
}

export function selectContract(
  contracts: readonly StudentContract[],
  wanted: string | null,
): ContractSelection {
  const chosen = contracts.find((row) => row.id === wanted) ?? null;
  const [focus] = contracts.toSorted(
    (left, right) => STATUS_ORDER.indexOf(left.status) - STATUS_ORDER.indexOf(right.status),
  );
  return { chosen, focus: chosen ?? focus ?? null };
}

/** The contract whose term covers a due date, the newest when two do. */
export function contractOn(
  contracts: readonly StudentContract[],
  date: string,
): StudentContract | null {
  return contracts.find((row) => row.startsOn <= date && row.endsOn >= date) ?? null;
}
