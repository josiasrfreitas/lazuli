import type { Student } from "@lazuli/db";
import { Prisma } from "@lazuli/db/prisma";
import { settleRegistrations } from "@lazuli/db/registrations";
import { followsClass, statusAfterClosing } from "@lazuli/domain/student-ledger";
import {
  ledgerClosingSchema,
  z,
  type LedgerClosing,
  type LedgerEnrollment,
  type StudentLedger,
} from "@lazuli/validators";
import {
  academicChange,
  academicChangeSchema,
  readAcademicImage,
  restoreAcademicImage,
} from "../../enrollment/academic-image.js";
import { cancelScheduledEntries } from "../../enrollment/cancel-scheduled-entries.js";
import { endEnrollment } from "../../enrollment/end.js";
import { setStudentStatus } from "../../students/status.js";
import { badRequest, conflict } from "../../trpc/errors.js";
import type { LedgerContext } from "./student-ledger-context.js";
import { chargeTitle, type Facts } from "./student-ledger-facts.js";
import { CLASS_WITHOUT_CONTRACT, recordEnrollment } from "./student-ledger-registration.js";
import { takeBackClasses } from "./student-ledger-sheet-classes.js";
import { dateBR, toDateOnly } from "./shared.js";

type Known = Facts & Pick<StudentLedger, "unlinkedClasses" | "details">;
type Status = Student["status"];
const id = z.string().uuid();
const recordSchema = z.object({
  closing: ledgerClosingSchema,
  contractId: id.nullable(),
  /** Charges paid in part whose rest nobody will ask for. */
  rests: z.array(id),
  /** Books nobody paid for, no longer ordered. */
  books: z.array(id),
  /** Orders with money in them that left a wrong record, and where they were. */
  orders: z.array(z.object({ id, contractId: id.nullable(), registrationId: id.nullable() })),
  academic: academicChangeSchema,
  /** The registration of an enrollment without a contract; null when it was made by the ending. */
  registration: z
    .object({
      backfillReason: z.string().nullable(),
      createdById: id.nullable(),
      updatedById: id.nullable(),
    })
    .nullable(),
});
/** What ending an enrollment did around the charges, as the change keeps it. */
export type ClosedEnrollment = {
  record: z.infer<typeof recordSchema>;
  status: { before: Status; after: Status } | null;
};

export function readClosed(row: {
  closing: Prisma.JsonValue;
  statusBefore: Status | null;
  statusAfter: Status | null;
}): ClosedEnrollment {
  const { closing, statusBefore: before, statusAfter: after } = row;
  return {
    record: recordSchema.parse(closing),
    status: before && after ? { before, after } : null,
  };
}

const enrollmentIn = ({ enrollments }: Facts, enrollmentId: string): LedgerEnrollment | undefined =>
  enrollments.find((row) => row.id === enrollmentId);
const isMistake = ({ reason }: LedgerClosing): boolean => reason === "MISTAKE";

function assertLastDay(on: string, { start, today }: { start: string; today: string }): void {
  if (on > today)
    throw badRequest("O último dia não pode ser futuro. Volte aqui no dia ou use a data de hoje.");
  const first = start < today ? start : today;
  if (on < first)
    throw badRequest(
      `Escolha um dia a partir de ${dateBR(first)}: antes dele a matrícula ainda não tinha começado.`,
    );
}

function assertEnding({ closing, now, today }: Ending, wanted: Facts): void {
  const before = enrollmentIn(now, closing.enrollmentId);
  const after = enrollmentIn(wanted, closing.enrollmentId);
  if (!before) throw badRequest("Esta matrícula não existe mais. Atualize a página.");
  if (isMistake(closing)) {
    if (after) throw badRequest("O cadastro errado precisa sair da lista. Atualize a página.");
    return;
  }
  if (before.endedOn && before.endedOn <= today)
    throw badRequest(`Esta matrícula já foi encerrada em ${dateBR(before.endedOn)}.`);
  if (after?.endedOn !== closing.on) throw badRequest("O último dia enviado não é o da prévia.");
  assertLastDay(closing.on, { start: before.start, today });
}

type Leaving = LedgerClosing["leaving"][number];
type OpenStay = Known["details"]["openStays"][string];
type Ending = { closing: LedgerClosing; now: Known; today: string };

/** The class as this enrollment has it, or as an entry that a class being left had scheduled. */
function stayIn({ closing, now }: Ending, stayId: string): { name: string; stay: OpenStay } | null {
  const { openStays } = now.details;
  const stay = openStays[stayId];
  const own = enrollmentIn(now, closing.enrollmentId)?.classes ?? [];
  const found = [...own, ...now.unlinkedClasses].find((row) => row.id === stayId);
  if (stay && found) return { name: found.name, stay };
  const follows = closing.leaving.some((row) => openStays[row.stayId]?.entries.includes(stayId));
  const elsewhere = now.enrollments
    .flatMap(({ classes }) => classes)
    .find((row) => row.id === stayId);
  return stay && elsewhere && follows ? { name: elsewhere.name, stay } : null;
}

function dayProblem(
  { on }: Leaving,
  { name, stay }: { name: string; stay: OpenStay },
): string | null {
  if (stay.scheduled !== (on === null))
    return `A entrada na turma ${name} mudou. Atualize a página.`;
  return on !== null && on < stay.leavesFrom
    ? `O aluno pode sair da turma ${name} a partir de ${dateBR(stay.leavesFrom)}.`
    : null;
}

/** Why the student cannot leave that class that way; null when they can. */
function leavingProblem(ending: Ending, leaving: Leaving): string | null {
  const { closing, today } = ending;
  const found = stayIn(ending, leaving.stayId);
  if (!found) return "Uma das turmas não é mais desta matrícula. Atualize a página.";
  const { name, stay } = found;
  const left = new Set(closing.leaving.map((row) => row.stayId));
  if (stay.entries.some((entry) => !left.has(entry)))
    return `Quem sai da turma ${name} também deixa a entrada já marcada em outra turma. Atualize a página.`;
  if (isMistake(closing))
    return stay.attended
      ? `O aluno já teve presença na turma ${name}, então ela fica no histórico. Mantenha a turma ou escolha “Desistiu”.`
      : null;
  if (leaving.on !== null && leaving.on > today)
    return `A saída da turma ${name} não pode ser futura.`;
  return dayProblem(leaving, found);
}

/** Nobody asks for the rest of what was paid in part. */
async function forgiveRests(
  { database, actor, now: clock, text }: LedgerContext,
  { now, wanted }: { now: Facts; wanted: Facts },
): Promise<string[]> {
  const after = new Map(wanted.charges.map((row) => [row.id, row]));
  const ids = now.charges.flatMap(({ id: chargeId, settled, receipts }) => {
    const next = after.get(chargeId);
    const forgiven = (next?.settled?.forgiven ?? 0) - (settled?.forgiven ?? 0);
    return forgiven > 0 && next?.receipts.length === receipts.length ? [chargeId] : [];
  });
  await database.installment.updateMany({
    where: { id: { in: ids }, waivedAt: null },
    data: { waivedAt: clock, waivedReason: text, updatedById: actor.id },
  });
  return ids;
}

type MovedOrder = ClosedEnrollment["record"]["orders"][number];
const ofEnrollment = (enrollmentId: string, contractId: string | null): Prisma.OrderWhereInput => ({
  OR: [{ registrationId: enrollmentId }, ...(contractId ? [{ contractId }] : [])],
});

/** Money that came in belongs to the student, even when the record it was written in was wrong. */
async function detachPaidOrders(
  { database, actor, studentId }: LedgerContext,
  { enrollmentId, contractId }: { enrollmentId: string; contractId: string | null },
): Promise<MovedOrder[]> {
  const received = {
    deletedAt: null,
    allocations: { some: { deletedAt: null, paymentEntry: { deletedAt: null } } },
  };
  const orders = await database.order.findMany({
    where: { ...ofEnrollment(enrollmentId, contractId), installments: { some: received } },
    select: {
      id: true,
      contractId: true,
      registrationId: true,
      contract: { select: { payerId: true } },
    },
    orderBy: { id: "asc" },
  });
  const by = { createdById: actor.id, updatedById: actor.id };
  for (const { id: orderId, contract } of orders)
    await database.order.update({
      where: { id: orderId },
      data: {
        contractId: null,
        registrationId: null,
        updatedById: actor.id,
        ...(contract && {
          payerId: contract.payerId,
          beneficiaries: { create: { studentId, ...by } },
        }),
      },
    });
  return orders.map(({ contract: _contract, ...order }) => order);
}

/** Before the charges are written: what they are read by is already as it will be. */
export async function beginClosing(
  context: LedgerContext,
  { now, wanted }: { now: Known; wanted: Facts },
): Promise<boolean> {
  const { closing, database, studentId, today } = context;
  if (!closing) return false;
  assertEnding({ closing, now, today }, wanted);
  const problem = closing.leaving
    .map((row) => leavingProblem({ closing, now, today }, row))
    .find((text) => text !== null);
  if (problem) throw badRequest(problem);
  const { contractId } = enrollmentIn(now, closing.enrollmentId)!;
  const { enrollmentId } = closing;
  const academic = await readAcademicImage(database, studentId);
  context.closed = {
    status: null,
    record: {
      closing,
      contractId,
      rests: await forgiveRests(context, { now, wanted }),
      books: [],
      orders: isMistake(closing)
        ? await detachPaidOrders(context, { enrollmentId, contractId })
        : [],
      academic: { before: academic, after: academic, createdActionIds: [] },
      registration: await database.registration.findFirst({
        where: { id: enrollmentId, studentId },
        select: { backfillReason: true, createdById: true, updatedById: true },
      }),
    },
  };
  return true;
}

/** A book whose every charge was cancelled is not ordered any more. */
async function cancelBooks(
  { database, actor, now, text }: LedgerContext,
  { enrollmentId, contractId }: { enrollmentId: string; contractId: string | null },
): Promise<string[]> {
  const orders = await database.order.findMany({
    where: {
      ...ofEnrollment(enrollmentId, contractId),
      kind: "MATERIAL",
      cancelledAt: null,
      installments: {
        // Of this same save, so a book given for free or cancelled before stays as it was.
        some: { OR: [{ waivedAt: now }, { deletedAt: now }] },
        none: { deletedAt: null, waivedAt: null },
      },
    },
    select: { id: true },
  });
  const books = orders.map((row) => row.id);
  await database.order.updateMany({
    where: { id: { in: books } },
    data: { cancelledAt: now, cancelledReason: text, updatedById: actor.id },
  });
  return books;
}

/** A class that was never attended leaves with the wrong record it was in. */
async function removeStay(
  { database, now, actor, text }: LedgerContext,
  enrollmentId: string,
): Promise<void> {
  const by = { now, staffUserId: actor.id, reason: text };
  await cancelScheduledEntries(database, { entries: { sourceEnrollmentId: enrollmentId }, ...by });
  await cancelScheduledEntries(database, { entries: { enrollmentId }, ...by });
  await database.enrollmentAction.updateMany({
    where: { enrollmentId, status: "SCHEDULED" },
    data: { status: "CANCELLED", cancelledAt: now, cancelledById: actor.id },
  });
  await database.pedagogicalProgress.updateMany({
    where: { enrollmentId, deletedAt: null },
    data: { deletedAt: now },
  });
  await database.admissionCandidate.updateMany({
    where: { enrollmentId, status: "ENROLLED", deletedAt: null },
    data: {
      enrollmentId: null,
      status: "WAITING",
      allocationPendingAt: now,
      allocationPendingReason: text,
    },
  });
  await database.enrollment.updateMany({
    where: { id: enrollmentId, deletedAt: null },
    data: { deletedAt: now },
  });
}

async function leaveClasses(context: LedgerContext, closing: LedgerClosing): Promise<void> {
  const { database, actor, now, text } = context;
  const { reason } = closing;
  // Classes first: a move out of one of them is cancelled together with it.
  const rows = closing.leaving.toSorted(
    (left, right) => Number(left.on === null) - Number(right.on === null),
  );
  for (const { stayId, on } of rows) {
    if (reason === "MISTAKE") await removeStay(context, stayId);
    else if (on)
      await endEnrollment({
        database,
        enrollmentId: stayId,
        reason,
        effectiveDate: toDateOnly(on),
        staffUserId: actor.id,
        now,
      });
    else
      await cancelScheduledEntries(database, {
        entries: { enrollmentId: stayId },
        reason: text,
        now,
        staffUserId: actor.id,
      });
  }
}

/** Keeps the civil date the same whichever zone reads the instant back. */
const middayInSaoPaulo = (date: string): Date => new Date(`${date}T12:00:00-03:00`);

async function endAgreement(
  context: LedgerContext,
  { closing, contractId }: Pick<ClosedEnrollment["record"], "closing" | "contractId">,
): Promise<void> {
  const { database, actor, now, today, commandId } = context;
  const { enrollmentId, on, reason, leaving } = closing;
  const registration = { id: enrollmentId, studentId: context.studentId };
  if (isMistake(closing)) {
    if (contractId)
      await database.contract.update({ where: { id: contractId }, data: { deletedAt: now } });
    await database.registration.updateMany({
      where: registration,
      data: { deletedAt: now, updatedById: actor.id },
    });
    return;
  }
  if (!contractId) {
    await database.registration.updateMany({
      where: registration,
      data: {
        endedOn: toDateOnly(on),
        updatedById: actor.id,
        // Its last day is its own when the class goes on, and then it stops following the class.
        ...(!followsClass({ id: enrollmentId, contractId }, closing) && { backfillReason: null }),
      },
    });
    return;
  }
  await database.contract.update({
    where: { id: contractId },
    data: {
      terminatedAt: on === today ? now : middayInSaoPaulo(on),
      terminationCommandId: commandId,
      terminationFingerprint: `student-ledger:${commandId}`,
      terminationSnapshot: {
        onLedger: true,
        reason,
        kind: reason === "SUSPENDED" ? "PAUSE" : "WITHDRAWAL",
        effectiveDate: on,
        recordedAt: now.toISOString(),
        settlementOrderId: null,
        enrollmentIds: leaving.map(({ stayId }) => stayId),
        actorId: actor.id,
      },
    },
  });
}

async function changeStatus(
  { database, studentId, actor, now, today }: LedgerContext,
  { closing, found }: { closing: LedgerClosing; found: Known },
): Promise<ClosedEnrollment["status"]> {
  const { status: before } = found.details;
  const { enrollmentId, reason } = closing;
  const after = statusAfterClosing(
    { enrollments: found.enrollments, otherStays: found.unlinkedClasses },
    { enrollmentId, reason, status: before, today },
  );
  if (!after) return null;
  await setStudentStatus({
    database,
    now,
    staffUserId: actor.id,
    values: { id: studentId, status: after },
  });
  return { before, after };
}

/** After the charges and the money: the agreement, the books, the classes and the situation. */
export async function finishClosing(
  context: LedgerContext,
  read: () => Promise<Known>,
): Promise<void> {
  const { closed, database, studentId } = context;
  if (!closed) return;
  const { record } = closed;
  const { closing, contractId } = record;
  const { enrollmentId } = closing;
  if (!isMistake(closing)) {
    const enrollment = enrollmentIn(await read(), enrollmentId);
    if (enrollment) await recordEnrollment(context, enrollment);
  }
  record.books = await cancelBooks(context, { enrollmentId, contractId });
  await endAgreement(context, record);
  await leaveClasses(context, closing);
  closed.status = await changeStatus(context, { closing, found: await read() });
  record.academic = academicChange(
    record.academic.before,
    await readAcademicImage(database, studentId),
  );
}

async function returnOrders(
  { database, actor }: LedgerContext,
  orders: MovedOrder[],
): Promise<void> {
  for (const { id: orderId, contractId, registrationId } of orders) {
    // The database takes no beneficiary, not even a removed one, in an order of a contract.
    if (contractId) await database.orderBeneficiary.deleteMany({ where: { orderId } });
    await database.order.update({
      where: { id: orderId },
      data: {
        contractId,
        registrationId,
        updatedById: actor.id,
        ...(contractId && { payerId: null }),
      },
    });
  }
}

async function returnAgreement(
  { database, studentId }: LedgerContext,
  { record, wanted }: { record: ClosedEnrollment["record"]; wanted: Facts },
): Promise<void> {
  const { closing, contractId } = record;
  const { enrollmentId } = closing;
  const mistake = isMistake(closing);
  if (contractId)
    await database.contract.update({
      where: { id: contractId, deletedAt: {} },
      data: mistake
        ? { deletedAt: null }
        : {
            terminatedAt: null,
            terminationCommandId: null,
            terminationFingerprint: null,
            terminationSnapshot: Prisma.DbNull,
          },
    });
  // Who wrote it says whether it still follows the class and the contract, so that comes back too.
  const written = record.registration ?? {
    backfillReason: CLASS_WITHOUT_CONTRACT,
    createdById: null,
    updatedById: null,
  };
  const where = { id: enrollmentId, studentId, deletedAt: {} };
  if (mistake) {
    await database.registration.updateMany({ where, data: { ...written, deletedAt: null } });
  } else if (!contractId) {
    const day = enrollmentIn(wanted, enrollmentId)?.endedOn;
    await database.registration.updateMany({
      where,
      data: { ...written, endedOn: day ? toDateOnly(day) : null },
    });
  }
}

/** The situation comes back, unless someone chose another one since. */
async function returnStatus(
  { database, studentId }: LedgerContext,
  status: ClosedEnrollment["status"],
): Promise<void> {
  if (!status) return;
  await database.student.updateMany({
    where: { id: studentId, status: status.after },
    data: { status: status.before },
  });
}

/**
 * Without the wrong record, a class with presence got an enrollment of its own. The history of that
 * change speaks of it, so linking keeps it; undone, it has to leave for the class to go back.
 */
async function dropBorn({ database, studentId }: LedgerContext, wanted: Facts): Promise<void> {
  const back = new Set(wanted.enrollments.map((row) => row.id));
  const charge = wanted.charges.find((row) => row.enrollmentId && !back.has(row.enrollmentId));
  if (charge)
    throw conflict(
      `A matrícula que ficou no lugar da excluída já tem cobrança: ${chargeTitle(charge)}. Exclua ou mude de matrícula essa cobrança e desfaça de novo.`,
    );
  const born = await database.registration.findMany({
    where: {
      studentId,
      deletedAt: null,
      id: { notIn: [...back] },
      backfillReason: CLASS_WITHOUT_CONTRACT,
      // Whatever else rests on it by now was not made by the change being undone.
      createdById: null,
      updatedById: null,
      risk: false,
      contract: null,
      orders: { none: { deletedAt: null } },
      renewals: { none: {} },
      enrollments: { none: { backfillReason: null } },
    },
    select: { id: true },
  });
  const ids = born.map((row) => row.id);
  await database.registrationEnrollment.deleteMany({ where: { registrationId: { in: ids } } });
  // What was charged on it and taken back finds its place again if it ever returns.
  await database.order.updateMany({
    where: { registrationId: { in: ids }, deletedAt: { not: null } },
    data: { registrationId: null },
  });
  await database.registration.deleteMany({ where: { id: { in: ids } } });
}

/** Brings back what each ending did around the charges, which then come back one by one. */
export async function reopenEnrollments(context: LedgerContext, wanted: Facts): Promise<boolean> {
  const { database, studentId, actor, now, undoing } = context;
  for (const { closed, sheet } of undoing) {
    if (sheet) await takeBackClasses(context, { sheet, keepsStatus: closed !== null });
    if (!closed) continue;
    const { record, status } = closed;
    await returnAgreement(context, { record, wanted });
    await returnOrders(context, record.orders);
    await database.order.updateMany({
      where: { id: { in: record.books } },
      data: { cancelledAt: null, cancelledReason: null, updatedById: actor.id },
    });
    await database.installment.updateMany({
      where: { id: { in: record.rests } },
      data: { waivedAt: null, waivedReason: null, updatedById: actor.id },
    });
    await restoreAcademicImage(database, {
      studentId,
      change: record.academic,
      actorId: actor.id,
      now,
    });
    await returnStatus(context, status);
  }
  if (!undoing.some(({ closed, sheet }) => closed ?? sheet)) return false;
  if (undoing.some(({ closed }) => closed && isMistake(closed.record.closing)))
    await dropBorn(context, wanted);
  // Classes and contracts are back by themselves; their links follow.
  await settleRegistrations(database, [studentId]);
  return true;
}

const isOnlyClass = ({
  agreed,
  contractId,
  credits,
  classes,
  id: own,
}: LedgerEnrollment): boolean =>
  !agreed && !contractId && credits.length === 0 && classes.length === 1 && classes[0]!.id === own;

/**
 * A class nobody linked goes with the terms around it, and ending one of them can place it
 * elsewhere. What has to be exact is which classes there are and until when.
 */
export function withPlacedClasses(
  { closing, sheet, undoing }: LedgerContext,
  { wanted, found }: { wanted: Facts; found: Known },
): Facts {
  if (!closing && !sheet && undoing.length === 0) return wanted;
  const placed = [...found.enrollments.flatMap(({ classes }) => classes), ...found.unlinkedClasses];
  const until = new Map(placed.map((stay) => [stay.id, stay.to]));
  const wantedStays = wanted.enrollments.flatMap(({ classes }) => classes);
  if (!wantedStays.every((stay) => until.get(stay.id) === stay.to)) return wanted;
  const previewed = new Map(wanted.enrollments.map((row) => [row.id, row]));
  const reached = new Set(found.enrollments.map((row) => row.id));
  return {
    charges: wanted.charges,
    enrollments: [
      ...found.enrollments.flatMap((row) => {
        const known = previewed.get(row.id);
        if (known) return [{ ...known, classes: row.classes }];
        return isOnlyClass(row) ? [row] : [];
      }),
      ...wanted.enrollments.filter((row) => !reached.has(row.id) && !isOnlyClass(row)),
    ],
  };
}
