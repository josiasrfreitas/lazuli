import { saoPauloDateOnly } from "@lazuli/domain";
import type { Prisma } from "@lazuli/db";
import type { ContractEndingKind } from "@lazuli/validators";
import { z } from "zod";
import { notFound } from "../../trpc/errors.js";
import { STUDENT_NOT_FOUND_MESSAGE, toDateOnlyString, type FinanceDatabase } from "./shared.js";
import { terminationKind } from "./termination-snapshot.js";

export type PeriodContractStatus =
  | "CURRENT"
  | "UPCOMING"
  | "ENDED"
  | "COMPLETED"
  | "TERMINATED"
  | "PAUSED";

export type PeriodContract = {
  id: string;
  startsOn: string;
  endsOn: string;
  status: PeriodContractStatus;
  /** Every order charged under it, the termination settlement included. */
  orderIds: string[];
};

export type PeriodClass = {
  enrollmentId: string;
  classId: string;
  className: string;
  /** The stage the student was in during this class, when progress was recorded. */
  stage: string | null;
};

/**
 * One academic period of the student, or a contract that no period covers. Contracts and classes
 * have no stored link: a contract belongs to every period its term overlaps.
 */
export type StudentPeriod = {
  key: string;
  periodId: string | null;
  name: string | null;
  startDate: string;
  endDate: string;
  current: boolean;
  classes: PeriodClass[];
  contracts: PeriodContract[];
};

type PeriodRow = { id: string; name: string; startDate: string; endDate: string };
type ContractRow = {
  id: string;
  startsOn: string | null;
  endsOn: string | null;
  /** How the contract was closed before its end, when it was. */
  closed: ContractEndingKind | null;
  orderIds: string[];
};
type EnrollmentRow = PeriodClass & { periodId: string };

export async function readStudentPeriods(
  database: FinanceDatabase,
  input: { studentId: string; now: Date },
): Promise<StudentPeriod[]> {
  const student = await database.student.findUnique({
    where: { id: input.studentId },
    select: { id: true },
  });
  if (!student) throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  const [contracts, enrollments] = await Promise.all([
    database.contract.findMany({
      where: { studentId: input.studentId, deletedAt: null },
      select: {
        id: true,
        startsOn: true,
        endsOn: true,
        terminatedAt: true,
        terminationSnapshot: true,
        orders: { where: { deletedAt: null }, select: { id: true } },
      },
    }),
    database.enrollment.findMany({
      where: { studentId: input.studentId, deletedAt: null, class: { deletedAt: null } },
      select: {
        id: true,
        class: { select: { id: true, portalClassName: true, semesterId: true } },
        progressRecords: {
          where: { deletedAt: null },
          orderBy: { startDate: "desc" },
          take: 1,
          select: { stage: { select: { name: true } } },
        },
      },
    }),
  ]);
  const contractRows = contracts.map((row) => ({
    id: row.id,
    startsOn: row.startsOn ? toDateOnlyString(row.startsOn) : null,
    endsOn: row.endsOn ? toDateOnlyString(row.endsOn) : null,
    closed: row.terminatedAt ? terminationKind(row.terminationSnapshot) : null,
    orderIds: [...row.orders.map((order) => order.id), ...settlementOrderIds(row)],
  }));
  const periods = await database.period.findMany({
    where: {
      deletedAt: null,
      OR: [
        { id: { in: enrollments.map((row) => row.class.semesterId) } },
        ...contractRows.flatMap(({ startsOn, endsOn }) =>
          startsOn && endsOn
            ? [{ startDate: { lte: new Date(endsOn) }, endDate: { gte: new Date(startsOn) } }]
            : [],
        ),
      ],
    },
    select: { id: true, name: true, startDate: true, endDate: true },
  });
  return buildStudentPeriods({
    today: saoPauloDateOnly(input.now),
    periods: periods.map((row) => ({
      ...row,
      startDate: toDateOnlyString(row.startDate),
      endDate: toDateOnlyString(row.endDate),
    })),
    contracts: contractRows,
    enrollments: enrollments.map((row) => ({
      enrollmentId: row.id,
      classId: row.class.id,
      className: row.class.portalClassName,
      periodId: row.class.semesterId,
      stage: row.progressRecords[0]?.stage.name ?? null,
    })),
  });
}

/** The settlement order is not linked to its contract; only the termination record names it. */
const settlementSchema = z.object({ settlementOrderId: z.string() });

export function settlementOrderIds(
  row: Pick<Prisma.ContractGetPayload<object>, "terminationSnapshot">,
): string[] {
  const settlement = settlementSchema.safeParse(row.terminationSnapshot);
  return settlement.success ? [settlement.data.settlementOrderId] : [];
}

/** Periods oldest first, each with its classes and the contracts whose term overlaps it. */
export function buildStudentPeriods(input: {
  today: string;
  periods: PeriodRow[];
  contracts: ContractRow[];
  enrollments: EnrollmentRow[];
}): StudentPeriod[] {
  const dated = input.contracts.flatMap((row) =>
    row.startsOn && row.endsOn
      ? [
          {
            id: row.id,
            startsOn: row.startsOn,
            endsOn: row.endsOn,
            orderIds: row.orderIds,
            status: status(
              { closed: row.closed, startsOn: row.startsOn, endsOn: row.endsOn },
              input.today,
            ),
          },
        ]
      : [],
  );
  const covered = new Set<string>();
  const periods = input.periods.map((period): StudentPeriod => {
    const contracts = dated.filter(
      (row) => row.startsOn <= period.endDate && row.endsOn >= period.startDate,
    );
    for (const row of contracts) covered.add(row.id);
    return {
      key: period.id,
      periodId: period.id,
      name: period.name,
      startDate: period.startDate,
      endDate: period.endDate,
      current: period.startDate <= input.today && period.endDate >= input.today,
      classes: input.enrollments
        .filter((row) => row.periodId === period.id)
        .map(({ enrollmentId, classId, className, stage }) => ({
          enrollmentId,
          classId,
          className,
          stage,
        })),
      contracts,
    };
  });
  const loose = dated
    .filter((row) => !covered.has(row.id))
    .map((row): StudentPeriod => ({
      key: `contract:${row.id}`,
      periodId: null,
      name: null,
      startDate: row.startsOn,
      endDate: row.endsOn,
      current: row.status === "CURRENT",
      classes: [],
      contracts: [row],
    }));
  return [...periods, ...loose]
    .filter((period) => period.classes.length > 0 || period.contracts.length > 0)
    .toSorted((left, right) => left.startDate.localeCompare(right.startDate));
}

const CLOSED = {
  COMPLETION: "COMPLETED",
  PAUSE: "PAUSED",
  WITHDRAWAL: "TERMINATED",
} as const satisfies Record<ContractEndingKind, PeriodContractStatus>;

function status(
  row: Pick<ContractRow, "closed"> & { startsOn: string; endsOn: string },
  today: string,
): PeriodContractStatus {
  if (row.closed) return CLOSED[row.closed];
  if (row.startsOn > today) return "UPCOMING";
  if (row.endsOn < today) return "ENDED";
  return "CURRENT";
}
