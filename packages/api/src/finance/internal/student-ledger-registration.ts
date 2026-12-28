import { settleRegistrations } from "@lazuli/db/registrations";
import { nearestContractUnits } from "@lazuli/domain";
import type { LedgerEnrollment } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { ChargePlan, LedgerContext } from "./student-ledger-context.js";
import type { Facts } from "./student-ledger-facts.js";
import { moneyBRL, toDateOnly } from "./shared.js";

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
