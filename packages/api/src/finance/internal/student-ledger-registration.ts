import type { LedgerEnrollment } from "@lazuli/validators";
import { badRequest } from "../../trpc/errors.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { toDateOnly } from "./shared.js";

const CLASS_WITHOUT_CONTRACT = "CLASS_WITHOUT_CONTRACT";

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
