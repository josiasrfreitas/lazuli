import { settleRegistrations } from "@lazuli/db/registrations";
import { createHash } from "node:crypto";
import {
  saoPauloDateOnly,
  studentStatusAfterTermination,
  terminationFeeCents,
} from "@lazuli/domain";
import type { StudentSituation } from "@lazuli/domain";
import type { Prisma } from "@lazuli/db";
import { DEFAULT_TERMINATION_FEE_PCT, type ContractTerminationConfirm } from "@lazuli/validators";
import { endEnrollment } from "../../enrollment/end.js";
import type { PreviousExit } from "../../enrollment/reopen.js";
import { lockStudentContracts } from "../../students/lock.js";
import { hasEffectiveEnrollment } from "../../students/status-options.js";
import { setStudentStatus } from "../../students/status.js";
import { badRequest, notFound } from "../../trpc/errors.js";
import { loadSettlementItems, settlementLine } from "./settlement-data.js";
import { lockInstallments } from "./payment-store.js";
import { validateTermination, type TerminationTerms } from "./termination-rules.js";
import { toDateOnly, toDateOnlyString, type FinanceDatabase } from "./shared.js";

const ISO_DAY_SUFFIX_START = -2;
const DAY_MS = 86_400_000;

const hash = (value: object): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const enrollmentSelect = {
  id: true,
  entryDate: true,
  exitDate: true,
  progressRecords: {
    where: { deletedAt: null, endDate: null },
    select: { startDate: true },
  },
  attendanceRows: {
    where: { deletedAt: null, status: "PRESENT", classSession: { deletedAt: null } },
    select: { classSession: { select: { date: true } } },
    orderBy: { classSession: { date: "desc" } },
    take: 1,
  },
  class: { select: { portalClassName: true } },
  actions: {
    where: { status: "SCHEDULED" },
    select: {
      id: true,
      kind: true,
      effectiveDate: true,
      semesterExits: { where: { publishedAt: { not: null } }, select: { id: true } },
    },
    orderBy: { id: "asc" },
  },
} satisfies Prisma.EnrollmentSelect;
type Enrollment = Prisma.EnrollmentGetPayload<{ select: typeof enrollmentSelect }>;
type SituatedContract = { id: string; studentId: string; student: { status: string } };
type TerminationLine = {
  id: string;
  sequence: number;
  dueDate: string;
  principalCents: number;
  chargesCents: number;
  version: string;
  paidCents: number;
};
export type TerminationPreview = {
  contractId: string;
  studentId: string;
  studentName: string;
  today: string;
  /** The day the contract began. */
  earliestEffectiveDate: string;
  /** A payment after the chosen end stays on record; staff are told about it. */
  lastPaymentOn: string | null;
  /** Books of this contract stay due: ending the course does not cancel them. */
  openMaterialCents: number;
  openPrincipalCents: number;
  overduePrincipalCents: number;
  waivedFuturePrincipalCents: number;
  chargesCents: number;
  defaultFeePct: number;
  defaultFeeCents: number;
  lines: TerminationLine[];
  /** Decides whether the student leaves or pauses together with the contract. */
  student: StudentSituation;
  enrollments: {
    id: string;
    className: string;
    /** An earlier end of the contract still keeps the attended classes inside the enrollment. */
    earliestExitDate: string;
    scheduledChanges: boolean;
    scheduledExitDate: string | null;
    semesterPublished: boolean;
  }[];
  version: string;
};

export async function previewContractTermination(
  database: FinanceDatabase,
  options: {
    contractId: string;
    now: Date;
  },
): Promise<TerminationPreview> {
  const { contractId, now } = options;

  const today = saoPauloDateOnly(now);
  const contract = await database.contract.findUnique({
    where: { id: contractId },
    include: { student: { select: { id: true, fullName: true, status: true } } },
  });
  if (!contract || contract.deletedAt) throw notFound("Contrato não encontrado.");
  if (contract.terminatedAt) throw badRequest("Este contrato já está encerrado.");
  const [installmentIds, materialIds, enrollments, lastPayment] = await Promise.all([
    openInstallmentIds(database, { contractId, kind: "TUITION" }),
    openInstallmentIds(database, { contractId, kind: "MATERIAL" }),
    activeEnrollments(database, { studentId: contract.studentId, today }),
    lastPaymentDate(database, contractId),
  ]);
  const material = terminationLines(await loadSettlementItems(database, materialIds), {
    today,
    now,
  });
  const settlementItems = await loadSettlementItems(database, installmentIds);
  const items = settlementItems.toSorted((left, right) => left.id.localeCompare(right.id));
  const lines = terminationLines(items, { today, now });
  const { openPrincipalCents, overduePrincipalCents, chargesCents } = terminationTotals(
    lines,
    today,
  );
  const student = await studentSituation(database, {
    contract,
    today,
    enrollmentIds: enrollments.map((row) => row.id),
  });
  const defaultFeePct = Number(contract.cancellationFeePct ?? DEFAULT_TERMINATION_FEE_PCT);
  return {
    contractId,
    studentId: contract.studentId,
    studentName: contract.student.fullName,
    today,
    earliestEffectiveDate: earliestEffectiveDate({
      today,
      contractStart: contract.startsOn ?? contract.agreedOn ?? contract.createdAt,
    }),
    lastPaymentOn: lastPayment && toDateOnlyString(lastPayment),
    openMaterialCents: material.reduce((sum, line) => sum + line.principalCents, 0),
    openPrincipalCents,
    overduePrincipalCents,
    waivedFuturePrincipalCents: openPrincipalCents - overduePrincipalCents,
    chargesCents,
    defaultFeePct,
    defaultFeeCents: terminationFeeCents(openPrincipalCents, defaultFeePct),
    lines,
    student,
    enrollments: enrollments.map((row) => projectEnrollment(row, today)),
    version: hash({ contract, today, lines, student, enrollments, items }),
  };
}

async function studentSituation(
  database: FinanceDatabase,
  {
    contract,
    today,
    enrollmentIds,
  }: { contract: SituatedContract; today: string; enrollmentIds: string[] },
): Promise<StudentSituation> {
  const { studentId } = contract;
  const day = toDateOnly(today);
  // Before the first class, a scheduled entry is cancelled with the withdrawal.
  const started = await hasEffectiveEnrollment(database, { studentId, today: day });
  return {
    status: contract.student.status,
    otherContract:
      (await database.contract.count({
        where: {
          studentId,
          id: { not: contract.id },
          deletedAt: null,
          terminatedAt: null,
          OR: [{ endsOn: null }, { endsOn: { gte: day } }],
        },
      })) > 0,
    upcomingEnrollments: started
      ? await database.enrollment.count({
          where: {
            studentId,
            deletedAt: null,
            exitDate: null,
            entryDate: { gt: day },
            // A scheduled move out of a class that ends now is cancelled with it.
            actions: {
              none: { status: "SCHEDULED", sourceEnrollmentId: { in: enrollmentIds } },
            },
          },
        })
      : 0,
  };
}

async function openInstallmentIds(
  database: FinanceDatabase,
  { contractId, kind }: { contractId: string; kind: "TUITION" | "MATERIAL" },
): Promise<string[]> {
  const rows = await database.installment.findMany({
    where: {
      deletedAt: null,
      order: { contractId, kind, deletedAt: null, cancelledAt: null },
    },
    select: { id: true },
    orderBy: [{ dueDate: "asc" }, { id: "asc" }],
  });
  return rows.map((row) => row.id);
}

async function lastPaymentDate(
  database: FinanceDatabase,
  contractId: string,
): Promise<Date | null> {
  const allocation = await database.paymentAllocation.findFirst({
    where: {
      deletedAt: null,
      paymentEntry: { deletedAt: null },
      installment: { deletedAt: null, order: { contractId, deletedAt: null } },
    },
    select: { paymentEntry: { select: { date: true } } },
    orderBy: { paymentEntry: { date: "desc" } },
  });
  return allocation?.paymentEntry.date ?? null;
}

function earliestEffectiveDate(input: { today: string; contractStart: Date }): string {
  const start = toDateOnlyString(input.contractStart);
  return start < input.today ? start : input.today;
}

function terminationTotals(
  lines: TerminationLine[],
  today: string,
): Pick<TerminationPreview, "openPrincipalCents" | "overduePrincipalCents" | "chargesCents"> {
  return {
    openPrincipalCents: lines.reduce((sum, line) => sum + line.principalCents, 0),
    overduePrincipalCents: lines
      .filter((line) => line.dueDate <= today)
      .reduce((sum, line) => sum + line.principalCents, 0),
    chargesCents: lines.reduce((sum, line) => sum + line.chargesCents, 0),
  };
}

async function activeEnrollments(
  database: FinanceDatabase,
  options: { studentId: string; today: string },
): Promise<Enrollment[]> {
  const { studentId, today } = options;
  return database.enrollment.findMany({
    where: {
      studentId,
      deletedAt: null,
      entryDate: { lte: toDateOnly(today) },
      OR: [{ exitDate: null }, { exitDate: { gt: toDateOnly(today) } }],
    },
    select: enrollmentSelect,
    orderBy: { id: "asc" },
  });
}

function terminationLines(
  items: Awaited<ReturnType<typeof loadSettlementItems>>,
  options: { today: string; now: Date },
): TerminationLine[] {
  const { today, now } = options;
  return items
    .filter((item) => !item.waivedAt)
    .map((item) => {
      const { quote, version } = settlementLine({ item, date: today, now });
      const chargesCents = quote.outstandingChargesCents;
      const principalCents = Math.max(
        0,
        quote.balanceCents + quote.newInterestCents - chargesCents,
      );
      return {
        id: item.id,
        sequence: item.sequenceNumber,
        dueDate: toDateOnlyString(item.dueDate),
        principalCents,
        chargesCents,
        version,
        paidCents: item.allocations.reduce(
          (sum, allocation) =>
            sum +
            allocation.amountCents -
            allocation.reversals.reduce((total, reversal) => total + reversal.amountCents, 0),
          0,
        ),
      };
    })
    .filter((line) => line.principalCents > 0 || line.chargesCents > 0);
}

/** The enrollment ends on its exit date itself, so an attended class pushes it one day on. */
function earliestExitDate(row: Enrollment, today: string): string {
  const attended = row.attendanceRows[0]?.classSession.date;
  const latest = [
    row.entryDate,
    ...row.progressRecords.map((progress) => progress.startDate),
    ...(attended ? [new Date(attended.getTime() + DAY_MS)] : []),
  ]
    .map((date) => toDateOnlyString(date))
    .toSorted()
    .at(-1)!;
  return latest < today ? latest : today;
}

function projectEnrollment(
  row: Enrollment,
  today: string,
): TerminationPreview["enrollments"][number] {
  const exit = row.actions.find((action) => action.kind === "EXIT" || action.kind === "PAUSE");
  let scheduledExitDate: string | null = null;
  if (exit?.effectiveDate) scheduledExitDate = toDateOnlyString(exit.effectiveDate);
  else if (row.exitDate) scheduledExitDate = toDateOnlyString(row.exitDate);
  return {
    id: row.id,
    className: row.class.portalClassName,
    earliestExitDate: earliestExitDate(row, today),
    scheduledChanges: row.actions.length > 0 || row.exitDate !== null,
    scheduledExitDate,
    semesterPublished: row.actions.some((action) => action.semesterExits.length > 0),
  };
}

export async function confirmContractTermination(input: {
  database: FinanceDatabase;
  values: ContractTerminationConfirm;
  staffUserId: string;
  now: Date;
}): Promise<{
  contractId: string;
  studentId: string;
  /** Null when the same confirmation is replayed: its audit record already exists. */
  outcome: {
    effectiveDate: string;
    waivedOverdueCents: number;
    totalCents: number;
    feeCents: number;
    /** Null when the student keeps the status they had. */
    studentStatus: ReturnType<typeof studentStatusAfterTermination>;
  } | null;
}> {
  const { database, values, staffUserId, now } = input;
  await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${values.commandId}, 0))`;
  const contract = await lockContract(database, values.contractId);
  if (!contract || contract.deletedAt) throw notFound("Contrato não encontrado.");
  const fingerprint = hash(values);
  if (contract.terminatedAt) {
    if (
      contract.terminationCommandId === values.commandId &&
      contract.terminationFingerprint === fingerprint
    )
      return { contractId: contract.id, studentId: contract.studentId, outcome: null };
    throw badRequest("Este contrato já está encerrado.");
  }
  await lockTerminationBalances(database, contract);
  const preview = await previewContractTermination(database, {
    contractId: values.contractId,
    now,
  });
  const terms = validateTermination(values, preview);
  const { totalCents } = terms.settlement;
  const settlementOrderId = await createSettlementOrder({
    database,
    contract,
    values,
    preview,
    totalCents,
    staffUserId,
  });
  const studentStatus = await persistTermination({
    database,
    contract,
    values,
    preview,
    terms,
    settlementOrderId,
    staffUserId,
    now,
    fingerprint,
  });
  return {
    contractId: contract.id,
    studentId: contract.studentId,
    outcome: {
      effectiveDate: terms.effectiveDate,
      waivedOverdueCents: terms.settlement.waivedOverduePrincipalCents,
      totalCents,
      feeCents: terms.settlement.feeCents,
      studentStatus,
    },
  };
}

/** The student first, as every operation on the whole record does. */
export async function lockContract(
  database: FinanceDatabase,
  contractId: string,
): Promise<Prisma.ContractGetPayload<Record<string, never>> | null> {
  const owner = await database.contract.findUnique({
    where: { id: contractId },
    select: { studentId: true },
  });
  if (!owner) return null;
  await lockStudentContracts(database, owner.studentId);
  return database.contract.findUnique({ where: { id: contractId } });
}

async function lockTerminationBalances(
  database: FinanceDatabase,
  contract: Prisma.ContractGetPayload<Record<string, never>>,
): Promise<void> {
  const ids = await database.installment.findMany({
    where: { order: { contractId: contract.id, kind: "TUITION" }, deletedAt: null },
    select: { id: true },
  });
  await lockInstallments(database, ids.map((row) => row.id).toSorted());
}

async function createSettlementOrder(input: {
  database: FinanceDatabase;
  contract: Prisma.ContractGetPayload<Record<string, never>>;
  values: ContractTerminationConfirm;
  preview: TerminationPreview;
  totalCents: number;
  staffUserId: string;
}): Promise<string | null> {
  const { database, contract, values, preview, totalCents, staffUserId } = input;
  if (totalCents === 0) return null;
  const order = await database.order.create({
    data: {
      payerId: contract.payerId,
      kind: "OTHER",
      principalAmountCents: totalCents,
      startDate: toDateOnly(preview.today),
      dueDay: Number(values.dueDate.slice(ISO_DAY_SUFFIX_START)),
      firstDueDate: toDateOnly(values.dueDate),
      installmentCount: 1,
      createdById: staffUserId,
      updatedById: staffUserId,
      beneficiaries: {
        create: {
          studentId: contract.studentId,
          createdById: staffUserId,
          updatedById: staffUserId,
        },
      },
      installments: {
        create: {
          sequenceNumber: 1,
          amountCents: totalCents,
          dueDate: toDateOnly(values.dueDate),
          createdById: staffUserId,
          updatedById: staffUserId,
        },
      },
    },
  });
  return order.id;
}

async function persistTermination(input: {
  database: FinanceDatabase;
  contract: Prisma.ContractGetPayload<Record<string, never>>;
  values: ContractTerminationConfirm;
  preview: TerminationPreview;
  terms: TerminationTerms;
  settlementOrderId: string | null;
  staffUserId: string;
  now: Date;
  fingerprint: string;
}): Promise<ReturnType<typeof studentStatusAfterTermination>> {
  const {
    database,
    contract,
    values,
    preview,
    terms,
    settlementOrderId,
    staffUserId,
    now,
    fingerprint,
  } = input;
  const { kind, effectiveDate, settlement } = terms;
  await waiveOpenInstallments({ database, preview, values, terms, now, staffUserId });
  const known = await studentRecordIds(database, contract.studentId);
  const previousExits: PreviousExit[] = [];
  for (const { id, earliestExitDate: earliest } of preview.enrollments)
    if (values.enrollmentIds.includes(id))
      previousExits.push(
        await endEnrollment({
          database,
          enrollmentId: id,
          reason: kind === "PAUSE" ? "SUSPENDED" : "DROPPED",
          effectiveDate: toDateOnly(effectiveDate > earliest ? effectiveDate : earliest),
          staffUserId,
          now,
        }),
      );
  const studentStatus = studentStatusAfterTermination(preview.student, {
    kind,
    enrollmentsKept: preview.enrollments.length - values.enrollmentIds.length,
  });
  if (studentStatus)
    await setStudentStatus({
      database,
      now,
      staffUserId,
      values: { id: contract.studentId, status: studentStatus },
    });
  await database.contract.update({
    where: { id: contract.id },
    data: {
      terminatedAt: effectiveDate === preview.today ? now : middayInSaoPaulo(effectiveDate),
      terminationCommandId: values.commandId,
      terminationFingerprint: fingerprint,
      terminationSnapshot: {
        ...preview,
        ...values,
        ...settlement,
        feePct: terms.feePct,
        kind,
        effectiveDate,
        waivedInstallmentIds: terms.waivedInstallmentIds,
        settlementOrderId,
        studentStatus,
        known,
        previousExits,
        actorId: staffUserId,
        recordedAt: now.toISOString(),
      },
    },
  });
  await settleRegistrations(database, [contract.studentId]);
  return studentStatus;
}

/** What already existed, removed records included, so undoing can tell what came later. */
async function studentRecordIds(
  database: FinanceDatabase,
  studentId: string,
): Promise<{ contracts: string[]; enrollments: string[] }> {
  const where = { studentId, deletedAt: {} };
  const contracts = await database.contract.findMany({ where, select: { id: true } });
  const enrollments = await database.enrollment.findMany({ where, select: { id: true } });
  return { contracts: contracts.map(({ id }) => id), enrollments: enrollments.map(({ id }) => id) };
}

/** Keeps the civil date the same whichever zone reads the instant back. */
function middayInSaoPaulo(date: string): Date {
  return new Date(`${date}T12:00:00-03:00`);
}

async function waiveOpenInstallments(input: {
  database: FinanceDatabase;
  preview: TerminationPreview;
  values: ContractTerminationConfirm;
  terms: TerminationTerms;
  now: Date;
  staffUserId: string;
}): Promise<void> {
  const { database, preview, values, terms, now, staffUserId } = input;
  const cause = terms.kind === "PAUSE" ? "Pausa nos estudos" : "Rescisão contratual";
  // Preserve prior receipts and original amounts. Open balances are replaced by the reviewed settlement.
  await database.installment.updateMany({
    where: { id: { in: preview.lines.map((line) => line.id) } },
    data: {
      waivedAt: now,
      waivedReason: `${cause}: ${values.reason}`,
      updatedById: staffUserId,
    },
  });
}
