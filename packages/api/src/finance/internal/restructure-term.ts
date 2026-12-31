import type { Prisma } from "@lazuli/db";
import { wouldLeave } from "@lazuli/db/registrations";
import { saoPauloDateOnly } from "@lazuli/domain";
import { allCrossedBy, crossedBy, dayBefore, lastDayIn } from "@lazuli/domain/registration-dates";
import { badRequest } from "../../trpc/errors.js";
import type { Term, TuitionChange } from "./restructure-schedule.js";
import type { SettlementItem } from "./settlement-data.js";
import { dateBR, toDateOnlyString, type FinanceDatabase } from "./shared.js";

export type ContractPeriod = {
  startsOn: Date | null;
  endsOn: Date | null;
  terminatedAt: Date | null;
  /** The other enrollments of the student, before and after this one. */
  others: Beside[];
};
type Beside = {
  start: string;
  end: string;
  endedOn: string | null;
  title: string;
  /** Still without a contract, so its start can be changed when its tuition is agreed. */
  waits: boolean;
  /** Known only by its class: a contract over all of it takes the class in, and it leaves. */
  joins: boolean;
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

/** The first of the others that the contract would go further into, up to this day. */
export function enteredBy(contract: ContractPeriod, until: string): Beside | undefined {
  const end = dateOnly(contract.endsOn);
  const start = dateOnly(contract.startsOn) ?? end;
  const change = {
    before: start ? { start, end: end ?? start } : null,
    after: { start: start ?? until, end: until },
  };
  const covered = ({ joins, ...row }: Beside): boolean =>
    joins && change.after.start <= row.start && lastDayIn(row) <= until;
  return allCrossedBy(
    change,
    contract.others.filter((row) => !covered(row)),
  ).toSorted((one, other) => one.start.localeCompare(other.start))[0];
}

const besideSelect = {
  id: true,
  startsOn: true,
  endsOn: true,
  endedOn: true,
  contract: { select: { startsOn: true, endsOn: true, terminatedAt: true, deletedAt: true } },
  semesters: {
    select: { semester: { select: { name: true } } },
    orderBy: { semester: { startDate: "asc" } },
  },
} satisfies Prisma.RegistrationSelect;
type BesideRow = Prisma.RegistrationGetPayload<{ select: typeof besideSelect }>;
type RecordedDays = Pick<BesideRow, "startsOn" | "endsOn"> & { endedOn: string | null };
/** Without a first day nobody knows where it is; without a last one, it has only the first. */
function daysOf({
  startsOn,
  endsOn,
  endedOn,
}: RecordedDays): Pick<Beside, "start" | "end" | "endedOn">[] {
  const start = dateOnly(startsOn);
  return start ? [{ start, end: dateOnly(endsOn) ?? start, endedOn }] : [];
}
function titleOf({ semesters }: Pick<BesideRow, "semesters">): string {
  const names = semesters.map(({ semester }) => semester.name).join(" e ");
  return names ? `A matrícula ${names}` : "A outra matrícula";
}
function besideOf({ contract, ...own }: BesideRow): Omit<Beside, "joins">[] {
  const agreed = contract?.deletedAt === null ? contract : null;
  const ended = agreed?.terminatedAt ? saoPauloDateOnly(agreed.terminatedAt) : null;
  const days = daysOf({
    startsOn: agreed?.startsOn ?? own.startsOn,
    endsOn: agreed?.endsOn ?? own.endsOn,
    endedOn: ended ?? dateOnly(own.endedOn),
  });
  return days.map((row) => ({ ...row, title: titleOf(own), waits: agreed === null }));
}
type Recorded = {
  contractId: string;
  studentId: string;
  registrationId: string | null;
  renewals: Pick<ContractPeriod, "startsOn" | "endsOn">[];
  /** Only the ones recorded after this. */
  since?: Date | undefined;
};
/** The other enrollments of the student, with a contract of their own or not. */
export async function enrollmentsBeside(
  database: FinanceDatabase,
  { contractId, studentId, registrationId, renewals, since }: Recorded,
): Promise<Beside[]> {
  const rows = await database.registration.findMany({
    where: {
      studentId,
      deletedAt: null,
      ...(registrationId && { id: { not: registrationId } }),
      ...(since && { createdAt: { gt: since } }),
    },
    select: besideSelect,
    orderBy: { id: "asc" },
  });
  const others: Beside[] = [];
  for (const row of rows)
    for (const beside of besideOf(row)) {
      const change = { studentId, contractId, endsOn: lastDayIn(beside), registrationId: row.id };
      const joins = beside.waits && (await wouldLeave(database, change));
      others.push({ ...beside, joins });
    }
  // One that nobody recorded an enrollment of is told only by its contract.
  for (const row of renewals)
    for (const days of daysOf({ ...row, endedOn: null }))
      others.push({ ...days, title: "A renovação", waits: false, joins: false });
  return others;
}

/**
 * A student has one enrollment at a time, so the last day goes no further into another. One that
 * already did can still be corrected, and brought back.
 */
export function assertTermFree(contract: ContractPeriod, { resultingEndsOn }: Term): void {
  const entered = resultingEndsOn && enteredBy(contract, resultingEndsOn);
  if (!entered) return;
  const { startsOn, endsOn } = contract;
  if (startsOn && entered.start <= toDateOnlyString(startsOn))
    throw badRequest(
      `${entered.title} vai até ${dateBR(lastDayIn(entered))} e já ocupa dias desta. O fim desta não pode passar de ${dateBR(toDateOnlyString(endsOn ?? startsOn))}. Para passar disso, mude antes o fim da outra.`,
    );
  throw badRequest(untilNext({ ...entered, startsOn: entered.start }));
}
type Next = Pick<Beside, "title" | "waits"> & { startsOn: string };
/** The last day there is, and the way past it while the next enrollment can still begin later. */
export const untilNext = ({ title, startsOn, waits }: Next): string =>
  [
    `${title} começa em ${dateBR(startsOn)}.`,
    `O fim desta pode ir até ${dateBR(dayBefore(startsOn))}.`,
    ...(waits
      ? ["Para passar disso, mude antes o início da próxima, ao combinar as mensalidades dela."]
      : []),
  ].join(" ");

type Days = Pick<Beside, "start" | "end">;
/** An ending is only undone while no other enrollment took the days that would come back. */
export function assertDaysFree(
  change: { before: Days | null; after: Days },
  others: Pick<Beside, "start" | "end" | "endedOn" | "title">[],
): void {
  const { after } = change;
  const taken = crossedBy(change, others);
  if (!taken) return;
  const way =
    taken.start < after.start
      ? `o fim dela para antes de ${dateBR(after.start)}`
      : `o início dela para depois de ${dateBR(after.end)}`;
  throw badRequest(
    `${taken.title}, de ${dateBR(taken.start)} a ${dateBR(lastDayIn(taken))}, já ocupa dias que voltariam para esta. Nada mudou. Antes, desfaça ou exclua essa matrícula, ou mude ${way}.`,
  );
}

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
