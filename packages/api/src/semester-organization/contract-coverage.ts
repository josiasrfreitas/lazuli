import type { Period, Prisma } from "@lazuli/db";
import { dateOnly } from "./data.js";

export const semesterContractSelect = {
  id: true,
  studentId: true,
  startsOn: true,
  endsOn: true,
} satisfies Prisma.ContractSelect;
export type SemesterContract = Prisma.ContractGetPayload<{ select: typeof semesterContractSelect }>;
export type NextSemester = Pick<Period, "id" | "name" | "startDate" | "endDate">;

export type ContractCoverage = {
  upcomingContract: SemesterContract | null;
  contract: SemesterContract | null;
  periodCovered: boolean;
  nextPeriodCovered: boolean;
  lastContract: SemesterContract | null;
};

/** Which contract holds on the entry day, and how far the contracts reach. */
export function contractCoverage(
  contracts: SemesterContract[],
  {
    row,
    semester,
    nextSemester,
    coverageDate,
  }: {
    row: { studentId: string };
    semester: Period;
    nextSemester: NextSemester | null;
    coverageDate: string;
  },
): ContractCoverage {
  const matching = contracts.filter((contract) => contract.studentId === row.studentId);
  const coveringContract =
    matching.find((contract) => contractCoversDate(contract, coverageDate)) ?? null;
  const upcomingContract = coveringContract
    ? null
    : (matching
        .filter((contract) => contract.startsOn && dateOnly(contract.startsOn) > coverageDate)
        .toSorted((left, right) => left.startsOn!.getTime() - right.startsOn!.getTime())[0] ??
      null);
  return {
    contract: coveringContract,
    upcomingContract,
    periodCovered: matching.some((contract) =>
      contractCoversPeriod(contract, {
        from: [dateOnly(semester.startDate), coverageDate].toSorted().at(-1)!,
        through: dateOnly(semester.endDate),
      }),
    ),
    nextPeriodCovered: Boolean(
      nextSemester &&
      matching.some((contract) =>
        contractCoversPeriod(contract, {
          from: dateOnly(nextSemester.startDate),
          through: dateOnly(nextSemester.endDate),
        }),
      ),
    ),
    lastContract: upcomingContract
      ? null
      : (matching.find(
          (contract) => contract.startsOn && dateOnly(contract.startsOn) <= coverageDate,
        ) ?? null),
  };
}

function contractCoversDate(contract: SemesterContract, date: string): boolean {
  return Boolean(
    contract.startsOn &&
    dateOnly(contract.startsOn) <= date &&
    contract.endsOn &&
    dateOnly(contract.endsOn) >= date,
  );
}

function contractCoversPeriod(
  contract: SemesterContract,
  { from, through }: { from: string; through: string },
): boolean {
  return Boolean(
    contract.startsOn &&
    contract.endsOn &&
    dateOnly(contract.startsOn) <= from &&
    dateOnly(contract.endsOn) >= through,
  );
}
