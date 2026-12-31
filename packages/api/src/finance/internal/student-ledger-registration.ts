import { settleRegistrations } from "@lazuli/db/registrations";
import { nearestContractUnits } from "@lazuli/domain";
import {
  allCrossedBy,
  crossedBy,
  dayAfter,
  dayBefore,
  freeAfter,
  lastDayIn,
} from "@lazuli/domain/registration-dates";
import { flipChange, rewindTo } from "@lazuli/domain/student-ledger";
import type { LedgerChange, LedgerEnrollment, StudentLedger } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { ChargePlan, LedgerContext } from "./student-ledger-context.js";
import type { Facts } from "./student-ledger-facts.js";
import { assertDaysFree, untilNext } from "./restructure-term.js";
import { readStudentLedger } from "./student-ledger.js";
import { dateBR, moneyBRL, toDateOnly, type FinanceDatabase } from "./shared.js";

export const CLASS_WITHOUT_CONTRACT = "CLASS_WITHOUT_CONTRACT";

/** How a charge belongs to an enrollment: by its contract, or by the enrollment itself. */
export type ChargeLink = { contractId: string | null; registrationId: string | null };

/** The enrollment's contract when it has one; without a contract it has to be on record. */
export async function linkOf(
  { database, studentId }: LedgerContext,
  enrollmentId: string,
): Promise<ChargeLink> {
  const contract = await database.contract.findFirst({
    where: { studentId, OR: [{ id: enrollmentId }, { registrationId: enrollmentId }] },
    select: { id: true },
  });
  if (contract) return { contractId: contract.id, registrationId: null };
  const registration = await database.registration.findFirst({
    where: { id: enrollmentId, studentId },
    select: { id: true },
  });
  if (!registration) throw badRequest("A matrícula desta cobrança não existe mais.");
  return { contractId: null, registrationId: registration.id };
}

/**
 * An enrollment known only by its class gets a record of its own, with the same id, once
 * something else has to belong to it.
 */
export async function recordEnrollment(
  { database, studentId, actor }: LedgerContext,
  { id, contractId, classes, ...period }: LedgerEnrollment,
): Promise<void> {
  if (contractId) return;
  const known = await database.registration.findFirst({ where: { id }, select: { id: true } });
  if (known) return;
  await database.registration.create({
    data: {
      id,
      studentId,
      startsOn: toDateOnly(period.start),
      endsOn: toDateOnly(period.end),
      endedOn: period.endedOn ? toDateOnly(period.endedOn) : null,
      risk: period.risk,
      createdById: actor.id,
      updatedById: actor.id,
      // Made from the class and not agreed by hand, so it goes on following the class.
      backfillReason: CLASS_WITHOUT_CONTRACT,
      enrollments: {
        create: classes.map((stay) => ({
          enrollmentId: stay.id,
          backfillReason: CLASS_WITHOUT_CONTRACT,
        })),
      },
    },
  });
}

type Beside = { now: Pick<StudentLedger, "details">; wanted: Facts };
const othersThan = ({ id }: LedgerEnrollment, { wanted }: Beside): LedgerEnrollment[] =>
  wanted.enrollments.filter((row) => row.id !== id);
const nameIn = ({ now: { details } }: Beside, { id }: LedgerEnrollment): string =>
  `A matrícula ${details.semesters[id]?.join(" e ") || "atual"}`;
/** One enrollment at a time, before or after the others, and never beside them. */
export function assertAlone(after: LedgerEnrollment, beside: Beside): void {
  const others = othersThan(after, beside);
  const crossed = crossedBy({ before: null, after }, others);
  if (!crossed) return;
  const until =
    after.start < crossed.start ? ` ou terminar até ${dateBR(dayBefore(crossed.start))}` : "";
  const way =
    crossed.contractId === null
      ? "Para pôr contrato na que já existe, use Combinar mensalidades nela, no financeiro do aluno."
      : "Para mudar a que já existe, edite-a.";
  throw badRequest(
    `${nameIn(beside, crossed)} vai até ${dateBR(lastDayIn(crossed))}. A nova pode começar em ${dateBR(freeAfter(crossed, others))}${until}. ${way}`,
  );
}
/**
 * The same for a contract from any other screen. Asked once it is linked: the enrollment it took,
 * such as one known only by its class, is its own by then.
 */
export async function assertContractAlone(
  database: FinanceDatabase,
  { studentId, contractId }: { studentId: string; contractId: string },
): Promise<void> {
  const now = await readStudentLedger(database, { studentId, now: new Date() });
  const own = now.enrollments.find((row) => row.contractId === contractId);
  if (own) assertAlone(own, { now, wanted: now });
}
/** A corrected period goes no further into another enrollment; what already crossed can be saved. */
export function assertApart(
  change: { before: LedgerEnrollment; after: LedgerEnrollment },
  beside: Beside,
): void {
  const { after } = change;
  const crossed = crossedBy(change, othersThan(after, beside));
  if (!crossed) return;
  const { start: startsOn, contractId } = crossed;
  const title = nameIn(beside, crossed);
  if (after.start < startsOn)
    throw badRequest(untilNext({ title, startsOn, waits: contractId === null }));
  const last = lastDayIn(crossed);
  throw badRequest(
    `${title} vai até ${dateBR(last)}. O início desta pode ser a partir de ${dateBR(dayAfter(last))}. Para começar antes, mude antes o fim dela.`,
  );
}
type Days = Pick<LedgerEnrollment, "start" | "end">;
const daysOf = (row: LedgerEnrollment): Days => ({
  start: row.start,
  end: lastDayIn(row),
});
function daysIn(rows: LedgerEnrollment[], id: string): Days | null {
  const row = rows.find((other) => other.id === id);
  return row ? daysOf(row) : null;
}
/** What was there once this change was in, or before it when it is the one being undone. */
function around(now: StudentLedger, change: LedgerChange): StudentLedger {
  const before = rewindTo(now, change.id);
  return change.undone ? flipChange(before, change.id) : before;
}
/** The ones made on another screen since then: the history does not tell when they came. */
async function madeElsewhere(
  { database, studentId }: LedgerContext,
  { now, change }: { now: StudentLedger; change: LedgerChange },
): Promise<Set<string>> {
  const told = now.changes.flatMap(({ enrollments }) => enrollments.map(({ id }) => id));
  const later = { createdAt: { gt: new Date(change.at) } };
  // An old contract may only have been given its enrollment since.
  const made = { OR: [{ contract: null, ...later }, { contract: later }] };
  const rows = await database.registration.findMany({
    where: { studentId, id: { notIn: told }, ...made },
    select: { id: true },
  });
  return new Set(rows.map(({ id }) => id));
}
/**
 * The days that come back may be of another enrollment by now. Two that already ran together at
 * the time can again. Asked once everything is written: a class back in its contract is not beside
 * it any more.
 */
export async function assertReturned(
  context: LedgerContext,
  { now, reached, change }: { now: StudentLedger; reached: Facts; change: LedgerChange },
): Promise<void> {
  const beside = { now, wanted: reached };
  const made = await madeElsewhere(context, { now, change });
  const then = around(now, change).enrollments.filter(({ id }) => !made.has(id));
  for (const after of reached.enrollments) {
    const came = othersThan(after, beside).filter((row) => {
      const moved = { before: daysIn(then, row.id), after: daysOf(row) };
      return allCrossedBy(moved, [after]).length > 0;
    });
    assertDaysFree(
      { before: daysIn(now.enrollments, after.id), after: daysOf(after) },
      came.map((row) => ({ ...row, title: nameIn(beside, row) })),
    );
  }
}
/** An enrollment has place for one contract, and the ones undone before give it to the next. */
export async function freeFromUndone(
  { database }: LedgerContext,
  { registrationId, contractId }: { registrationId: string; contractId: string },
): Promise<void> {
  await database.contract.updateMany({
    where: { registrationId, id: { not: contractId }, deletedAt: { not: null } },
    data: { registrationId: null },
  });
}

/** The contract that left was what said which enrollment this one goes on from. */
export async function forgetRenewal(
  { database }: LedgerContext,
  registrationId: string,
): Promise<void> {
  await database.registration.updateMany({
    // One renewed by hand before its contract still goes on from the same.
    where: { id: registrationId, backfillReason: { not: null } },
    data: { renewedFromId: null },
  });
}

/** A tuition after the last day takes the period to it, and undoing brings the day back. */
export async function writePeriods(
  { database, studentId, actor }: LedgerContext,
  { before, wanted }: { before: Facts; wanted: Facts },
): Promise<void> {
  const known = new Map(before.enrollments.map((row) => [row.id, row]));
  const moved = wanted.enrollments.filter(({ id, contractId, end, endOfDay }) => {
    const now = known.get(id);
    // Without its contract, the enrollment says the period it always had.
    const loses = now?.contractId !== null && contractId === null;
    return now && !loses && (now.end !== end || now.endOfDay !== endOfDay);
  });
  for (const { id, start, end, endOfDay } of moved) {
    const day = { endsOn: toDateOnly(end), endsOfDay: endOfDay ?? null };
    await database.registration.updateMany({
      where: { id, studentId },
      data: { ...day, updatedById: actor.id },
    });
    await database.contract.updateMany({
      where: { studentId, OR: [{ id }, { registrationId: id }] },
      data: {
        ...day,
        ...(end > start && { durationMonths: nearestContractUnits({ start, end }) }),
      },
    });
  }
  if (moved.length > 0) await settleRegistrations(database, [studentId]);
}

const asksFee = (side: ChargePlan["now"]): boolean =>
  side?.kind === "ENROLLMENT_FEE" && !side.canceled;

/** The fee is printed in the contract, so there is one, in as many installments as agreed. */
export async function assertOneFee(
  { database }: LedgerContext,
  plans: ChargePlan[],
): Promise<void> {
  const contractIds = plans.flatMap(({ now, wanted, enrollment }) =>
    asksFee(wanted) &&
    enrollment?.contractId &&
    !(asksFee(now) && now?.enrollmentId === wanted?.enrollmentId)
      ? [enrollment.contractId]
      : [],
  );
  for (const contractId of new Set(contractIds)) {
    const fees = await database.order.findMany({
      where: {
        contractId,
        kind: "ENROLLMENT_FEE",
        cancelledAt: null,
        installments: { some: { deletedAt: null, waivedAt: null } },
      },
      orderBy: { createdAt: "asc" },
      select: { principalAmountCents: true },
    });
    const [known, another] = fees;
    if (known && another)
      throw badRequest(
        `Esta matrícula já tem taxa, de ${moneyBRL(known.principalAmountCents)}. Mude o valor ou o vencimento dela, ou lance esta como “Avulsa”.`,
      );
  }
}
