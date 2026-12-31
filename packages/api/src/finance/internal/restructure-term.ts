import type { Prisma } from "@lazuli/db";
import { dayBefore } from "@lazuli/domain/registration-dates";
import { badRequest } from "../../trpc/errors.js";
import type { Term, TuitionChange } from "./restructure-schedule.js";
import type { SettlementItem } from "./settlement-data.js";
import { dateBR, toDateOnlyString, type FinanceDatabase } from "./shared.js";

export type ContractPeriod = {
  startsOn: Date | null;
  endsOn: Date | null;
  terminatedAt: Date | null;
  /** The renewals, and whatever other enrollment begins after this one. */
  renewals: NextRecord[];
};
type NextRecord = {
  startsOn: Date | null;
  title?: string;
  waits?: boolean;
  /** The last day of one known only by its class: a contract over all of it takes the class in. */
  joinsBy?: Date | null;
};
/** What a new last day does, said before confirmation; staff may still go ahead. */
export type TermWarning = {
  code: "TERM_SHORTENED";
  endsOn: string;
  resultingEndsOn: string;
  /** Tuition still charged after the new last day; the new date alone cancels nothing. */
  laterInstallments: number;
};

const dateOnly = (date: Date | null): string | null => date && toDateOnlyString(date);

export function contractTerm(contract: ContractPeriod, wanted: string | undefined): Term {
  const startsOn = dateOnly(contract.startsOn);
  const endsOn = dateOnly(contract.endsOn);
  if (wanted) {
    if (contract.terminatedAt)
      throw badRequest("O contrato já foi encerrado. A data de término não muda mais.");
    if (startsOn && wanted <= startsOn)
      throw badRequest(`O término precisa ser depois do início do contrato, ${dateBR(startsOn)}.`);
  }
  return { startsOn, endsOn, resultingEndsOn: wanted ?? endsOn };
}

/** One that waits for its contract still has a start to be changed, when its tuition is agreed. */
type Next = { startsOn: string; title: string; waits: boolean };
/** The earliest enrollment that would already be running on the given last day. */
export function renewalWithin(
  { renewals }: Pick<ContractPeriod, "renewals">,
  endsOn: string,
): Next | null {
  const starts = renewals.flatMap(({ startsOn, title = "A renovação", waits = false, joinsBy }) => {
    const joins = joinsBy && toDateOnlyString(joinsBy) <= endsOn;
    return startsOn && !joins ? [{ startsOn: toDateOnlyString(startsOn), title, waits }] : [];
  });
  const [first] = starts.toSorted((one, other) => one.startsOn.localeCompare(other.startsOn));
  return first && first.startsOn <= endsOn ? first : null;
}

const OF_CLASS = "CLASS_WITHOUT_CONTRACT";
const nextSelect = {
  startsOn: true,
  endsOn: true,
  backfillReason: true,
  createdById: true,
  updatedById: true,
  _count: { select: { orders: true, renewals: true } },
  endedOn: true,
  contract: { select: { startsOn: true, terminatedAt: true, deletedAt: true } },
  semesters: {
    select: { semester: { select: { name: true } } },
    orderBy: { semester: { startDate: "asc" } },
  },
} satisfies Prisma.RegistrationSelect;
type NextRow = Prisma.RegistrationGetPayload<{ select: typeof nextSelect }>;
/** One given up before it began takes no day. */
const isGivenUp = ({ startsOn, endedOn }: Pick<NextRow, "startsOn" | "endedOn">): boolean =>
  startsOn !== null && endedOn !== null && endedOn <= startsOn;
/** Whatever staff wrote or charged on it keeps it apart from a contract that covers its class. */
function lastOfClass({ _count, ...row }: Omit<NextRow, "contract" | "semesters">): Date | null {
  const isTouched = row.createdById ?? row.updatedById;
  const isAlone = !isTouched && _count.orders + _count.renewals === 0;
  return isAlone && row.backfillReason === OF_CLASS ? row.endsOn : null;
}
function asNext({ contract, semesters, ...own }: NextRow): NextRecord {
  const agreed = contract?.deletedAt === null ? contract : null;
  const startsOn = agreed?.startsOn ?? own.startsOn;
  const endedOn = agreed?.terminatedAt ?? own.endedOn;
  const names = semesters.map(({ semester }) => semester.name).join(" e ");
  const title = names ? `A matrícula ${names}` : "A próxima matrícula";
  return {
    startsOn: isGivenUp({ startsOn, endedOn }) ? null : startsOn,
    title,
    waits: agreed === null,
    joinsBy: agreed ? null : lastOfClass(own),
  };
}
/** The student's enrollments that begin after this contract, with a contract of their own or not. */
export async function enrollmentsAfter(
  database: FinanceDatabase,
  contract: Pick<ContractPeriod, "startsOn"> & { studentId: string; registrationId: string | null },
): Promise<NextRecord[]> {
  const { studentId, registrationId, startsOn: from } = contract;
  if (!from) return [];
  const rows = await database.registration.findMany({
    where: { studentId, deletedAt: null, ...(registrationId && { id: { not: registrationId } }) },
    select: nextSelect,
    orderBy: { id: "asc" },
  });
  return rows.map((row) => asNext(row)).filter(({ startsOn }) => startsOn && startsOn > from);
}

/**
 * A student has one enrollment at a time, so the last day goes no further into the next. One that
 * already did can still be corrected, and brought back.
 */
export function assertTermFree(contract: ContractPeriod, { endsOn, resultingEndsOn }: Term): void {
  if (!resultingEndsOn || (endsOn && resultingEndsOn <= endsOn)) return;
  const next = renewalWithin(contract, resultingEndsOn);
  if (next) throw badRequest(untilNext(next));
}
/** The last day there is, and the way past it while the next enrollment can still begin later. */
export const untilNext = ({ title, startsOn, waits }: Next): string =>
  [
    `${title} começa em ${dateBR(startsOn)}.`,
    `O fim desta pode ir até ${dateBR(dayBefore(startsOn))}.`,
    ...(waits
      ? ["Para passar disso, mude antes o início da próxima, ao combinar as mensalidades dela."]
      : []),
  ].join(" ");

/** Due dates of the whole tuition once the requested changes are saved. */
function resultingDueDates(items: SettlementItem[], tuition: TuitionChange[]): string[] {
  const removed = new Set(tuition.flatMap((plan) => plan.removed.map((row) => row.installmentId)));
  const moved = new Map(
    tuition.flatMap((plan) =>
      plan.moved.map((row) => [row.installmentId, row.resultingDueDate] as const),
    ),
  );
  return [
    ...items
      .filter((item) => item.order.kind === "TUITION" && !item.waivedAt && !removed.has(item.id))
      .map((item) => moved.get(item.id) ?? toDateOnlyString(item.dueDate)),
    ...tuition.flatMap((plan) => plan.added.map((line) => line.dueDate)),
  ];
}

export function termWarnings(
  { endsOn, resultingEndsOn }: Term,
  { items, tuition }: { items: SettlementItem[]; tuition: TuitionChange[] },
): TermWarning[] {
  if (!resultingEndsOn || !endsOn || resultingEndsOn >= endsOn) return [];
  const dates = resultingDueDates(items, tuition);
  const laterInstallments = dates.filter((date) => date > resultingEndsOn).length;
  return [{ code: "TERM_SHORTENED", endsOn, resultingEndsOn, laterInstallments }];
}
