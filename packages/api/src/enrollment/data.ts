import { keepPeriods, settleRegistrations } from "@lazuli/db/registrations";
import type { Prisma, TransactionClient } from "@lazuli/db";
import { dateOnlyUtc } from "./effective-date.js";
import { assertTrackAvailable } from "./eligibility.js";
import {
  STUDENT_STATUS_LABELS,
  type enrollmentCreateInputSchema,
  type z,
} from "@lazuli/validators";

import { loadActiveStage } from "../classes/guards.js";
import { contractAt } from "@lazuli/db/formation";
import {
  MISSING_ENTRY_CONTRACT,
  saoPauloDateOnly,
  type ContinuityProgressEnd,
} from "@lazuli/domain";
import { badRequest, notFound } from "../trpc/errors.js";
import {
  CLASS_ARCHIVED_MESSAGE,
  CLASS_NOT_FOUND_MESSAGE,
  DUPLICATE_ACTIVE_ENROLLMENT_MESSAGE,
  ENROLLMENT_NOT_FOUND_MESSAGE,
  PERSONALIZED_REQUIRES_STAGE_MESSAGE,
  REGULAR_CLASS_MISSING_STAGE_MESSAGE,
  REGULAR_REJECTS_STAGE_MESSAGE,
  STUDENT_NOT_FOUND_MESSAGE,
} from "./errors.js";

type EnrollmentCreateInput = z.infer<typeof enrollmentCreateInputSchema>;

/** Keys touched here plus the ones `loadActiveStage` (classes/guards) structurally requires. */
export type EnrollmentDatabase = Pick<
  TransactionClient,
  | "$kysely"
  | "$queryRaw"
  | "enrollment"
  | "contract"
  | "pedagogicalProgress"
  | "class"
  | "student"
  | "stage"
  | "period"
  | "track"
  | "user"
  | "enrollmentAction"
>;

export type EnrollmentSummary = {
  id: string;
  studentId: string;
  classId: string;
  entryDate: Date;
  capacityOverrideReason: string | null;
};

export type ProgressSummary = {
  id: string;
  stageId: string;
  startDate: Date;
};

export type EnrollmentCreateResult = {
  enrollment: EnrollmentSummary;
  progress: ProgressSummary;
  /** Placeholder for the S-FIN-1 order prompt; enrollment never writes billing (finance is Phase 2). */
  orderPromptRequired: true;
};

export type EnrollableClass = {
  id: string;
  status: "ACTIVE" | "ARCHIVED";
  scheduleType: "REGULAR" | "PERSONALIZED" | "VIP";
  sharedStageId: string | null;
  semesterId: string | null;
  capacity: number;
};

const enrollmentSummarySelect = {
  id: true,
  studentId: true,
  classId: true,
  entryDate: true,
  capacityOverrideReason: true,
} as const;

export const progressSummarySelect = {
  id: true,
  stageId: true,
  startDate: true,
} as const;

export type EnrollmentCloseReason = "TRANSFERRED" | "DROPPED" | "SUSPENDED" | "COMPLETED";

const activeEnrollmentSelect = {
  id: true,
  studentId: true,
  classId: true,
  entryDate: true,
  exitDate: true,
  class: { select: { scheduleType: true, semesterId: true } },
  progressRecords: {
    where: { endDate: null, deletedAt: null },
    select: { stageId: true, stagePlanId: true, assessmentId: true },
  },
} satisfies Prisma.EnrollmentSelect;

export type ActiveEnrollment = Prisma.EnrollmentGetPayload<{
  select: typeof activeEnrollmentSelect;
}>;

/**
 * Loads an enrollment that must exist and still be active (`exitDate IS NULL`), with its active
 * progress stage and class schedule type. Shared by `transfer` and `close`; `notActiveMessage`
 * lets each caller phrase the already-closed rejection in its own terms.
 */
export async function loadActiveEnrollment(input: {
  database: EnrollmentDatabase;
  enrollmentId: string;
  notActiveMessage: string;
}): Promise<ActiveEnrollment> {
  await lockEnrollmentOwner(input.database, input.enrollmentId);
  const enrollment = await input.database.enrollment.findUnique({
    where: { id: input.enrollmentId },
    select: activeEnrollmentSelect,
  });

  if (enrollment === null) {
    throw notFound(ENROLLMENT_NOT_FOUND_MESSAGE);
  }
  if (enrollment.exitDate !== null) {
    throw badRequest(input.notActiveMessage);
  }
  return enrollment;
}

/**
 * Closes an enrollment and its active `PedagogicalProgress` with one reason and effective date.
 * Progress closes first to respect the one-active-progress partial unique index. Writes no finance
 * rows — academic close/transfer never mutates billing (spec §5.3). Shared by `transfer`/`close`.
 */
export async function closeActiveEnrollment(input: {
  database: EnrollmentDatabase;
  enrollmentId: string;
  effectiveDate: Date;
  reason: EnrollmentCloseReason;
  /** Leaving the class can also finish or repeat the stage, which the history tells apart. */
  progressReason?: ContinuityProgressEnd;
}): Promise<void> {
  await input.database.pedagogicalProgress.updateMany({
    where: { enrollmentId: input.enrollmentId, endDate: null },
    data: { endDate: input.effectiveDate, endReason: input.progressReason ?? input.reason },
  });
  const { studentId } = await input.database.enrollment.update({
    where: { id: input.enrollmentId },
    data: { exitDate: input.effectiveDate, exitReason: input.reason },
    select: { studentId: true },
  });
  await settleRegistrations(input.database, [studentId]);
}

export async function createEnrollment(input: {
  database: EnrollmentDatabase;
  values: EnrollmentCreateInput;
  staffUserId: string;
  now: Date;
}): Promise<EnrollmentCreateResult> {
  const today = saoPauloDateOnly(input.now);
  const entryDate = input.values.entryDate ?? new Date(today);
  if (dateOnlyUtc(entryDate) < today) {
    throw badRequest("A data de entrada deve ser hoje ou futura.");
  }
  await lockStudentEnrollment(input.database, input.values.studentId);
  const comeback = await comebackNote({
    database: input.database,
    studentId: input.values.studentId,
  });
  const classRow = await loadEnrollableClass({
    database: input.database,
    classId: input.values.classId,
  });
  const stageId = await resolveInitialStageId({
    database: input.database,
    classRow,
    stageId: input.values.stageId,
  });

  await assertNoDuplicateActiveEnrollment({
    database: input.database,
    studentId: input.values.studentId,
    classId: classRow.id,
  });
  const created = await insertEnrollmentWithProgress({
    database: input.database,
    values: { ...input.values, entryDate },
    stageId,
  });
  await input.database.enrollmentAction.create({
    data: {
      enrollmentId: created.enrollment.id,
      kind: "ENTRY",
      status: dateOnlyUtc(entryDate) > today ? "SCHEDULED" : "APPLIED",
      effectiveDate: entryDate,
      recordedById: input.staffUserId,
      justification: comeback,
    },
  });
  if (dateOnlyUtc(entryDate) === today)
    await activateEnrolledStudent(input.database, input.values.studentId);
  return created;
}

/** Whoever starts in a class is active again, whatever the previous situation was. */
export async function activateEnrolledStudent(
  database: EnrollmentDatabase,
  studentId: string,
): Promise<void> {
  await database.student.updateMany({
    where: { id: studentId, status: { not: "ACTIVE" } },
    data: { status: "ACTIVE" },
  });
}

/**
 * Placing a student who had left for good is staff's decision to bring them back, recorded on the
 * entry itself. The worker reactivates such a student only when it finds this note, so an entry
 * scheduled before the departure never does it.
 */
export async function comebackNote(input: {
  database: EnrollmentDatabase;
  studentId: string;
}): Promise<string | null> {
  const student = await input.database.student.findUnique({
    where: { id: input.studentId },
    select: { status: true },
  });

  if (student === null) {
    throw notFound(STUDENT_NOT_FOUND_MESSAGE);
  }
  return student.status === "DROPPED" || student.status === "COMPLETED"
    ? `Retorno do aluno, que estava como ${STUDENT_STATUS_LABELS[student.status]}.`
    : null;
}

export async function loadEnrollableClass(input: {
  database: EnrollmentDatabase;
  classId: string;
}): Promise<EnrollableClass> {
  const classRow = await input.database.class.findUnique({
    where: { id: input.classId },
    select: {
      id: true,
      status: true,
      scheduleType: true,
      sharedStageId: true,
      semesterId: true,
      capacity: true,
    },
  });

  if (classRow === null) {
    throw notFound(CLASS_NOT_FOUND_MESSAGE);
  }
  if (classRow.status === "ARCHIVED") {
    throw badRequest(CLASS_ARCHIVED_MESSAGE);
  }
  return classRow;
}

export async function resolveInitialStageId(input: {
  database: EnrollmentDatabase;
  classRow: EnrollableClass;
  stageId: string | undefined;
}): Promise<string> {
  if (input.classRow.scheduleType !== "PERSONALIZED") {
    return resolveRegularStageId({ classRow: input.classRow, stageId: input.stageId });
  }
  return resolvePersonalizedStageId({ database: input.database, stageId: input.stageId });
}

function resolveRegularStageId(input: {
  classRow: EnrollableClass;
  stageId: string | undefined;
}): string {
  if (input.stageId !== undefined) {
    throw badRequest(REGULAR_REJECTS_STAGE_MESSAGE);
  }
  if (input.classRow.sharedStageId === null) {
    // Unreachable: a REGULAR class always has sharedStageId (DB CHECK). Kept for narrowing.
    throw badRequest(REGULAR_CLASS_MISSING_STAGE_MESSAGE);
  }
  return input.classRow.sharedStageId;
}

async function resolvePersonalizedStageId(input: {
  database: EnrollmentDatabase;
  stageId: string | undefined;
}): Promise<string> {
  if (input.stageId === undefined) {
    throw badRequest(PERSONALIZED_REQUIRES_STAGE_MESSAGE);
  }
  const stage = await loadActiveStage({ database: input.database, stageId: input.stageId });
  return stage.id;
}

export async function assertNoDuplicateActiveEnrollment(input: {
  database: EnrollmentDatabase;
  studentId: string;
  classId: string;
}): Promise<void> {
  const active = await input.database.enrollment.count({
    where: { studentId: input.studentId, classId: input.classId, exitDate: null },
  });

  if (active > 0) {
    throw badRequest(DUPLICATE_ACTIVE_ENROLLMENT_MESSAGE);
  }
}

async function insertEnrollmentWithProgress(input: {
  database: EnrollmentDatabase;
  values: EnrollmentCreateInput;
  stageId: string;
}): Promise<EnrollmentCreateResult> {
  const opened = await openEnrollmentAtStage({
    database: input.database,
    studentId: input.values.studentId,
    classId: input.values.classId,
    entryDate: input.values.entryDate ?? new Date(saoPauloDateOnly(new Date())),
    stageId: input.stageId,
    capacityOverrideReason: undefined,
  });

  return { ...opened, orderPromptRequired: true };
}

/**
 * Inserts an enrollment and its initial active `PedagogicalProgress` at `stageId`, both starting
 * on `entryDate`. Shared by `enrollment.create` (S-ENR-1) and the open half of `enrollment.transfer`
 * (S-ENR-2). The order prompt is added by the create caller only.
 */
export async function openEnrollmentAtStage(input: {
  database: EnrollmentDatabase;
  /** Chosen by whoever previewed it; one that was undone comes back with the same id. */
  enrollmentId?: string | undefined;
  studentId: string;
  classId: string;
  entryDate: Date;
  stageId: string;
  capacityOverrideReason: string | undefined;
  /** Class formation and transfers go on without a contract, and tell it is pending. */
  contractPending?: boolean;
  stagePlanId?: string | null;
  assessmentId?: string | null;
}): Promise<{ enrollment: EnrollmentSummary; progress: ProgressSummary }> {
  await lockStudentEnrollment(input.database, input.studentId);
  await assertVipSeatAvailable(input);
  await assertTrackAvailable(input);
  if (!input.contractPending && !(await hasEntryContract(input)))
    throw badRequest(MISSING_ENTRY_CONTRACT);
  const enrollment = await writeEnrollment(input);
  const progress = await input.database.pedagogicalProgress.create({
    data: {
      enrollmentId: enrollment.id,
      stageId: input.stageId,
      startDate: input.entryDate,
      stagePlanId: input.stagePlanId ?? null,
      assessmentId: input.assessmentId ?? null,
    },
    select: progressSummarySelect,
  });
  await settleRegistrations(input.database, [input.studentId]);

  return { enrollment, progress };
}

async function writeEnrollment({
  database,
  enrollmentId,
  studentId,
  classId,
  entryDate,
  capacityOverrideReason,
}: Parameters<typeof openEnrollmentAtStage>[0]): Promise<EnrollmentSummary> {
  const data = {
    studentId,
    classId,
    entryDate,
    ...(capacityOverrideReason === undefined ? {} : { capacityOverrideReason }),
  };
  const undone =
    enrollmentId !== undefined &&
    (await database.enrollment.count({
      where: { id: enrollmentId, studentId, classId, deletedAt: { not: null } },
    })) > 0;
  if (undone)
    return database.enrollment.update({
      where: { id: enrollmentId, deletedAt: {} },
      data: { ...data, deletedAt: null, exitDate: null, exitReason: null },
      select: enrollmentSummarySelect,
    });
  return database.enrollment.create({
    data: { ...data, ...(enrollmentId !== undefined && { id: enrollmentId }) },
    select: enrollmentSummarySelect,
  });
}

export async function hasEntryContract(input: {
  database: EnrollmentDatabase;
  studentId: string;
  entryDate: Date;
}): Promise<boolean> {
  const contract = await input.database.contract.findFirst({
    where: { studentId: input.studentId, ...contractAt(input.entryDate) },
    select: { id: true },
  });
  return contract !== null;
}

async function assertVipSeatAvailable(input: {
  database: EnrollmentDatabase;
  classId: string;
  entryDate: Date;
}): Promise<void> {
  const [vip] = await input.database.$queryRaw<{ name: string }[]>`
    SELECT portal_class_name AS name FROM "Class"
    WHERE id = ${input.classId}::uuid AND schedule_type = 'VIP' FOR UPDATE
  `;
  if (!vip) return;
  const occupant = await input.database.enrollment.findFirst({
    where: {
      classId: input.classId,
      deletedAt: null,
      OR: [{ exitDate: null }, { exitDate: { gt: input.entryDate } }],
    },
    select: { id: true },
  });
  if (occupant) throw badRequest(`A turma VIP ${vip.name} já possui aluno neste período.`);
}

/** Serialize entries and cancellations for one student until the transaction commits. */
export async function lockStudentEnrollment(
  database: Pick<Prisma.TransactionClient, "$queryRaw">,
  studentId: string,
): Promise<void> {
  await keepPeriods(database);
  const key = `enrollment:${studentId.toLowerCase()}`;
  await database.$queryRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0)) IS NULL AS locked
  `;
}

export async function lockEnrollmentOwner(
  database: EnrollmentDatabase,
  enrollmentId: string,
): Promise<void> {
  const enrollment = await database.enrollment.findUnique({
    where: { id: enrollmentId },
    select: { studentId: true },
  });
  if (!enrollment) throw notFound(ENROLLMENT_NOT_FOUND_MESSAGE);
  await lockStudentEnrollment(database, enrollment.studentId);
}
