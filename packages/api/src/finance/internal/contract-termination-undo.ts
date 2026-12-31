import { settleRegistrations } from "@lazuli/db/registrations";
import { Prisma } from "@lazuli/db/prisma";
import { saoPauloDateOnly } from "@lazuli/domain";
import { dayBefore } from "@lazuli/domain/registration-dates";
import {
  studentStatusSchema,
  type ContractEndingKind,
  type ContractTerminationUndo,
  type z,
} from "@lazuli/validators";
import {
  cancelledMovements,
  closedMemberships,
  reopenEnrollment,
  restoreMovements,
  type ReopenedMembership,
} from "../../enrollment/reopen.js";
import { returningSeats, type FullClass } from "../../enrollment/returning-seats.js";
import { badRequest, notFound } from "../../trpc/errors.js";
import { lockContract } from "./contract-termination.js";
import { remainingAllocationCents } from "./payment-net.js";
import { lockInstallments } from "./payment-store.js";
import { assertDaysFree, enrollmentsBeside } from "./restructure-term.js";
import {
  readTerminationSnapshot,
  terminationKind,
  type TerminationSnapshot,
} from "./termination-snapshot.js";
import { toDateOnlyString, type FinanceDatabase } from "./shared.js";

type StudentStatus = z.infer<typeof studentStatusSchema>;

export type TerminationUndoReview = {
  contractId: string;
  studentId: string;
  studentName: string;
  kind: ContractEndingKind;
  effectiveDate: string;
  /** Installments that go back to being charged. */
  reopened: { count: number; cents: number };
  /** The unpaid settlement, which is cancelled. */
  settlementCents: number;
  classes: string[];
  /** Classes archived since, where the student stays only in the history. */
  archivedClasses: string[];
  overCapacity: FullClass[];
  /** Next-period places that returned to review and have to be published again. */
  toRepublish: number;
  /** Null when the student keeps the current status. */
  studentStatus: StudentStatus | null;
  /** Why it cannot be undone and what to do about it. Empty when it can. */
  blockers: string[];
};

type Plan = {
  review: TerminationUndoReview;
  snapshot: TerminationSnapshot;
  installmentIds: string[];
  memberships: ReopenedMembership[];
  movements: Awaited<ReturnType<typeof cancelledMovements>>;
};
type EndedContract = Prisma.ContractGetPayload<Record<string, never>> & { terminatedAt: Date };

export async function reviewTerminationUndo(
  database: FinanceDatabase,
  { contractId, now }: { contractId: string; now: Date },
): Promise<TerminationUndoReview> {
  const contract = await database.contract.findUnique({ where: { id: contractId } });
  const plan = await planUndo(database, { contract: endedContract(contract), now });
  return plan.review;
}

/** Takes back exactly what one termination did. Payments and reversals are never touched. */
export async function undoContractTermination(input: {
  database: FinanceDatabase;
  values: ContractTerminationUndo;
  staffUserId: string;
  now: Date;
}): Promise<TerminationUndoReview> {
  const { database, values, staffUserId, now } = input;
  const contract = endedContract(await lockContract(database, values.contractId));
  await lockCharges(database, contract);
  const { review, snapshot, installmentIds, memberships, movements } = await planUndo(database, {
    contract,
    now,
  });
  if (review.blockers.length > 0) throw badRequest(review.blockers.join(" "));
  await database.installmentAdjustment.updateMany({
    where: { id: { in: reversalAdjustmentIds(snapshot) } },
    data: { deletedAt: now, updatedById: staffUserId },
  });
  await database.installment.updateMany({
    where: { id: { in: installmentIds } },
    data: { waivedAt: null, waivedReason: null, updatedById: staffUserId },
  });
  if (snapshot.settlementOrderId)
    await database.order.updateMany({
      where: { id: snapshot.settlementOrderId, cancelledAt: null },
      data: {
        cancelledAt: now,
        cancelledReason: "Rescisão desfeita",
        updatedById: staffUserId,
      },
    });
  for (const membership of memberships)
    await reopenEnrollment(database, {
      membership,
      previous: snapshot.previousExits.find((row) => row.enrollmentId === membership.id),
      staffUserId,
      now,
    });
  await restoreMovements(database, {
    ...movements,
    studentId: contract.studentId,
    at: snapshot.recordedAt,
  });
  if (review.studentStatus)
    await database.student.update({
      where: { id: contract.studentId },
      data: { status: review.studentStatus },
    });
  await database.contract.update({
    where: { id: contract.id },
    data: {
      terminatedAt: null,
      terminationCommandId: null,
      terminationFingerprint: null,
      terminationSnapshot: Prisma.DbNull,
    },
  });
  await settleRegistrations(database, [contract.studentId]);
  await assertTermReturns(database, { contract, snapshot });
  return review;
}

/** Another enrollment, with a contract or not, may have taken since then the days that come back. */
async function assertTermReturns(
  database: FinanceDatabase,
  { contract, snapshot }: { contract: EndedContract; snapshot: TerminationSnapshot },
): Promise<void> {
  if (!contract.startsOn || !contract.endsOn) return;
  const start = toDateOnlyString(contract.startsOn);
  const end = toDateOnlyString(contract.endsOn);
  const { known, recordedAt } = snapshot;
  const later = { createdAt: { gt: recordedAt } };
  const contracted = known ? { id: { notIn: known.contracts } } : later;
  const others = await enrollmentsBeside(database, {
    contractId: contract.id,
    studentId: contract.studentId,
    registrationId: contract.registrationId,
    renewals: [],
    only: { OR: [{ contract: null, ...later }, { contract: contracted }] },
  });
  const before = { start, end: dayBefore(snapshot.effectiveDate) };
  assertDaysFree({ before, after: { start, end } }, others);
}

function endedContract(
  contract: Prisma.ContractGetPayload<Record<string, never>> | null,
): EndedContract {
  if (!contract || contract.deletedAt) throw notFound("Contrato não encontrado.");
  if (!contract.terminatedAt) throw badRequest("Este contrato não está encerrado.");
  return { ...contract, terminatedAt: contract.terminatedAt };
}

/** No payment may reach the settlement, nor the tuition being reopened, meanwhile. */
async function lockCharges(database: FinanceDatabase, contract: EndedContract): Promise<void> {
  const { settlementOrderId } = readTerminationSnapshot(contract);
  const rows = await database.installment.findMany({
    where: {
      OR: [
        { order: { contractId: contract.id } },
        ...(settlementOrderId ? [{ orderId: settlementOrderId }] : []),
      ],
    },
    select: { id: true },
  });
  await lockInstallments(database, rows.map(({ id }) => id).toSorted());
}

async function planUndo(
  database: FinanceDatabase,
  { contract, now }: { contract: EndedContract; now: Date },
): Promise<Plan> {
  const { studentId } = contract;
  const snapshot = readTerminationSnapshot(contract);
  const student = await database.student.findUniqueOrThrow({
    where: { id: studentId },
    select: { fullName: true, status: true },
  });
  const tuition = await waivedByTermination(database, snapshot);
  const { open: memberships, archived } = await closedMemberships(database, {
    studentId,
    ids: snapshot.enrollmentIds,
  });
  const returning = memberships.map((row) => ({
    ...row,
    exitDate: previousExitDate(snapshot, row.id),
  }));
  const movements = await cancelledMovements(database, { studentId, at: snapshot.recordedAt });
  const seats = await returningSeats(database, [...returning, ...movements.memberships]);
  const settlement = await settlementState(database, snapshot);
  const later = await laterRecords(database, { contract, snapshot, now });
  return {
    snapshot,
    installmentIds: tuition.ids,
    memberships,
    movements,
    review: {
      contractId: contract.id,
      studentId,
      studentName: student.fullName,
      kind: terminationKind(contract.terminationSnapshot),
      effectiveDate: snapshot.effectiveDate,
      reopened: { count: tuition.count, cents: tuition.cents },
      settlementCents: settlement.cents,
      classes: [...memberships, ...movements.memberships].map((row) => row.class.portalClassName),
      archivedClasses: archived.map((row) => row.class.portalClassName),
      overCapacity: seats.overCapacity,
      toRepublish: movements.toRepublish,
      studentStatus: statusAfterUndo(snapshot, {
        current: student.status,
        inClass: returning.some((row) => !row.exitDate || row.exitDate > now),
      }),
      blockers: undoBlockers({
        onLedger: snapshot.onLedger,
        paidSettlement: settlement.paid,
        later,
        vipTaken: seats.vipTaken,
      }),
    },
  };
}

function previousExitDate(snapshot: TerminationSnapshot, id: string): Date | null {
  const date = snapshot.previousExits.find((row) => row.enrollmentId === id)?.exitDate;
  return date ? new Date(date) : null;
}

/**
 * Whoever is back in a class is active, even when another termination had changed the status.
 * Otherwise the previous status returns, unless someone changed it by hand since then.
 */
function statusAfterUndo(
  snapshot: TerminationSnapshot,
  { current, inClass }: { current: string; inClass: boolean },
): StudentStatus | null {
  if (inClass) return current === "ACTIVE" ? null : "ACTIVE";
  const before = studentStatusSchema.safeParse(snapshot.student?.status).data;
  return before && snapshot.studentStatus === current && before !== current ? before : null;
}

function reversalAdjustmentIds({ reversedTuition }: TerminationSnapshot): string[] {
  return Object.values(reversedTuition).flatMap(({ adjustmentId }) => adjustmentId ?? []);
}

/** Tuition that goes back to its original terms, and how much more is charged because of it. */
async function waivedByTermination(
  database: FinanceDatabase,
  snapshot: TerminationSnapshot,
): Promise<{ ids: string[]; count: number; cents: number }> {
  const { lines, reversedTuition, recordedAt } = snapshot;
  const rows = await database.installment.findMany({
    where: {
      deletedAt: null,
      order: { deletedAt: null, cancelledAt: null },
      OR: [
        { id: { in: lines.map(({ id }) => id) }, waivedAt: recordedAt },
        { id: { in: Object.keys(reversedTuition) } },
      ],
    },
    select: {
      id: true,
      waivedAt: true,
      amountCents: true,
      adjustments: { where: { deletedAt: null }, select: { id: true, amountCents: true } },
      allocations: {
        where: { deletedAt: null, paymentEntry: { deletedAt: null } },
        select: {
          amountCents: true,
          reversals: {
            where: { deletedAt: null, reversal: { deletedAt: null } },
            select: { amountCents: true },
          },
        },
      },
    },
  });
  const ours = new Set(reversalAdjustmentIds(snapshot));
  const charged = rows.map((row) => {
    const paid = row.allocations.reduce((sum, line) => sum + remainingAllocationCents(line), 0);
    const total = (adjustments: { amountCents: number }[]): number =>
      Math.max(
        0,
        adjustments.reduce((sum, line) => sum + line.amountCents, row.amountCents) - paid,
      );
    const now = row.waivedAt ? 0 : total(row.adjustments);
    return total(row.adjustments.filter(({ id }) => !ours.has(id))) - now;
  });
  return {
    ids: rows.map(({ id }) => id),
    count: charged.filter((cents) => cents > 0).length,
    cents: charged.reduce((sum, cents) => sum + cents, 0),
  };
}

async function settlementState(
  database: FinanceDatabase,
  { settlementOrderId }: TerminationSnapshot,
): Promise<{ cents: number; paid: boolean }> {
  if (!settlementOrderId) return { cents: 0, paid: false };
  const order = await database.order.findFirst({
    where: { id: settlementOrderId, cancelledAt: null, deletedAt: null },
    select: { principalAmountCents: true },
  });
  if (!order) return { cents: 0, paid: false };
  const allocations = await database.paymentAllocation.findMany({
    where: {
      deletedAt: null,
      paymentEntry: { deletedAt: null },
      installment: { orderId: settlementOrderId },
    },
    select: {
      amountCents: true,
      reversals: {
        where: { deletedAt: null, reversal: { deletedAt: null } },
        select: { amountCents: true },
      },
    },
  });
  return {
    cents: order.principalAmountCents,
    paid: allocations.some((row) => remainingAllocationCents(row) > 0),
  };
}

type LaterRecords = { contract: boolean; restructure: boolean; classes: string[] };

async function laterRecords(
  database: FinanceDatabase,
  {
    contract,
    snapshot: { known, recordedAt },
    now,
  }: { contract: EndedContract; snapshot: TerminationSnapshot; now: Date },
): Promise<LaterRecords> {
  const { studentId } = contract;
  const later = { createdAt: { gt: recordedAt } };
  const contracts = await database.contract.count({
    where: {
      studentId,
      deletedAt: null,
      terminatedAt: null,
      ...(known ? { id: { notIn: known.contracts } } : later),
    },
  });
  const enrollments = await database.enrollment.findMany({
    where: {
      studentId,
      deletedAt: null,
      ...(known ? { id: { notIn: known.enrollments } } : later),
      OR: [{ exitDate: null }, { exitDate: { gt: new Date(saoPauloDateOnly(now)) } }],
    },
    select: { class: { select: { portalClassName: true } } },
  });
  const restructures = await database.contractRestructure.count({
    where: { contractId: contract.id, deletedAt: null, ...later },
  });
  return {
    contract: contracts > 0,
    restructure: restructures > 0,
    classes: enrollments.map((row) => row.class.portalClassName),
  };
}

function undoBlockers(input: {
  onLedger: boolean;
  paidSettlement: boolean;
  later: LaterRecords;
  vipTaken: string[];
}): string[] {
  const { onLedger, paidSettlement, later, vipTaken } = input;
  return [
    onLedger &&
      "Esta matrícula foi encerrada pela página do financeiro do aluno. Desfaça no histórico de alterações de lá.",
    paidSettlement &&
      "O acerto desta rescisão já recebeu pagamento. Cancele esse recebimento no Financeiro do aluno e tente de novo.",
    later.contract &&
      "O aluno já tem outro contrato, feito depois desta rescisão. Rescinda o contrato novo antes de desfazer esta.",
    later.restructure &&
      "As parcelas deste contrato foram reorganizadas depois da rescisão. Para o aluno voltar, crie um contrato novo.",
    later.classes.length > 0 &&
      `O aluno já entrou em outra turma depois da rescisão (${later.classes.join(", ")}). Encerre essa matrícula em Turmas e tente de novo.`,
    vipTaken.length > 0 &&
      `A turma VIP ${vipTaken.join(", ")} já está com outro aluno. Encerre a matrícula dele em Turmas e tente de novo.`,
  ].filter((message) => typeof message === "string");
}
