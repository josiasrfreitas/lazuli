import { updateProfileNote } from "../notes/legacy.js";
import { saveContractDetails } from "./contract-details.js";
import { attachDocumentSession } from "../student-documents/router.js";
import { enrollNewStudent, allocateIntakeStudent, resumeStudentIntake } from "./intake.js";
import { studentIntakeOptions } from "./intake-options.js";
import { readStudentPendingActions } from "./pending-actions.js";
import { searchIds } from "../search.js";
import { enrollmentSubject, studentSubject } from "../activity/subjects.js";
import { activityMoney } from "../activity/format.js";
import { activityTransaction, recordActivity } from "../activity/record.js";
import {
  studentCreateInputSchema,
  studentIntakeOptionsSchema,
  studentIntakeEnrollSchema,
  studentIntakeAllocateSchema,
  studentIntakeResumeSchema,
  studentCompletionInputSchema,
  studentDeletionSchema,
  studentIdInputSchema,
  studentListInputSchema,
  studentListOutputSchema,
  studentListRowSchema,
  studentSearchInputSchema,
  studentSetStatusInputSchema,
  STUDENT_STATUS_LABELS,
  studentUpdateContactProcedureInputSchema,
  studentUpdateNotesInputSchema,
  civilDateSchema,
  STUDENT_FILTER_OPTION_SEARCH_MAX_LENGTH,
  z,
} from "@lazuli/validators";

import { adminProcedure, capabilityProcedure, router } from "../trpc/init.js";
import { holdsCapability } from "../trpc/rbac.js";
import { createStudent, readStudentProfile, searchStudents, updateStudentContact } from "./data.js";
import { listStudents, previewStudent } from "./list.js";
import { setStudentStatus } from "./status.js";
import { readStudentPedagogy } from "./pedagogy.js";
import { readStudentAttendanceHistory } from "./attendance-history.js";
import { readStudentPedagogyCards } from "./pedagogy-cards.js";
import { deleteStudent, previewStudentDeletion, restoreStudent } from "./deletion.js";
import { completeStudent } from "./completion.js";
import { readStudentHealth, readStudentHealthBatch } from "./health.js";
import { TRPCError } from "@trpc/server";
import { readStudentAgenda } from "./agenda.js";

const INTAKE_CONTRACT_TIMEOUT_MS = 30_000;
const FILTER_OPTION_LIMIT = 50;
const HEALTH_PAGE_LIMIT = 50;
const MAX_AGENDA_DAYS = 31;
const DAY_MS = 86_400_000;

function futureIntakeDescription(hasPlan: boolean): string {
  return hasPlan
    ? "Entrada no próximo semestre com turma planejada."
    : "Entrada no próximo semestre sem turma definida.";
}

function currentIntakeDescription(hasClass: boolean): string {
  return hasClass
    ? "Entrada neste semestre com turma definida."
    : "Entrada neste semestre sem turma definida.";
}

/*
 * These three mutations register a student and may create the contract in the same call, so
 * for now the whole mutation requires the contract capability. Splitting them, so a profile
 * without it can register and leave the contract pending, awaits the owner's decision.
 */
const CONTRACTS = "contracts-receivables";
const intakeProcedure = capabilityProcedure(CONTRACTS);
/** It reads and removes contracts and charges, so both classes are required. */
const removalProcedure = capabilityProcedure("student-removal", CONTRACTS);
const REMOVAL_TIMEOUT_MS = 30_000;

export const studentsRouter = router({
  saveContractDetails,
  refreshHealth: adminProcedure.input(studentIdInputSchema).mutation(async ({ ctx, input }) => {
    const student = await ctx.db.student.findFirst({
      where: { id: input.id, deletedAt: null },
      select: { id: true },
    });
    if (!student) throw new TRPCError({ code: "NOT_FOUND", message: "Aluno não encontrado." });
    if (!ctx.studentHealthRefreshQueue)
      throw new TRPCError({
        code: "SERVICE_UNAVAILABLE",
        message: "Não foi possível iniciar a atualização. Tente novamente.",
      });
    try {
      return { runId: await ctx.studentHealthRefreshQueue.enqueue(input.id, ctx.staffUser.id) };
    } catch {
      throw new TRPCError({
        code: "SERVICE_UNAVAILABLE",
        message: "Não foi possível iniciar a atualização. Os dados foram preservados.",
      });
    }
  }),
  healthRefreshStatus: adminProcedure
    .input(studentIdInputSchema.extend({ runId: z.string().uuid() }).strict())
    .query(async ({ ctx, input }) => {
      const status = await ctx.studentHealthRefreshQueue?.status({
        runId: input.runId,
        studentId: input.id,
        actorId: ctx.staffUser.id,
      });
      return { status: status ?? "UNAVAILABLE" };
    }),
  healthBatch: adminProcedure
    .input(z.object({ ids: z.array(z.string().uuid()).max(HEALTH_PAGE_LIMIT) }).strict())
    .query(({ ctx, input }) =>
      readStudentHealthBatch({ database: ctx.db, ids: input.ids, now: ctx.now ?? new Date() }),
    ),
  health: adminProcedure
    .input(studentIdInputSchema)
    .query(({ ctx, input }) =>
      readStudentHealth({ database: ctx.db, id: input.id, now: ctx.now ?? new Date() }),
    ),
  agenda: adminProcedure
    .input(
      studentIdInputSchema
        .extend({ from: civilDateSchema, to: civilDateSchema })
        .refine(
          ({ from, to }) =>
            to >= from && Date.parse(to) - Date.parse(from) <= MAX_AGENDA_DAYS * DAY_MS,
          { message: "Escolha um período de até 31 dias." },
        ),
    )
    .query(({ ctx, input }) =>
      readStudentAgenda(
        { database: ctx.db, staffUser: ctx.staffUser, now: ctx.now ?? new Date() },
        input,
      ),
    ),
  resumeIntake: intakeProcedure.input(studentIntakeResumeSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "students.resumeIntake",
      options: input.contract ? { timeout: INTAKE_CONTRACT_TIMEOUT_MS } : undefined,
      work: async (database) => {
        const result = await resumeStudentIntake({
          database,
          values: input,
          recordedById: ctx.staffUser.id,
          now: ctx.now ?? new Date(),
        });
        await attachDocumentSession(database, {
          sessionId: input.documentSessionId,
          studentId: result.studentId,
          ownerId: ctx.staffUser.id,
        });
        return result;
      },
      describe: async (result, database) => {
        const subject = await studentSubject(database, result.studentId);
        if (result.contractId)
          await recordActivity(database, {
            context: ctx,
            action: "finance.createMonthlyContract",
            details: {
              subject: { type: "contract", id: result.contractId, name: subject.name },
              deduplicationKey: `finance.contract:${result.contractId}`,
            },
          });
        return {
          subject,
          description:
            input.entryPeriod === "NEXT"
              ? futureIntakeDescription(Boolean(input.planId))
              : "Entrada neste semestre registrada no cadastro.",
        };
      },
    }),
  ),
  pendingActions: adminProcedure.input(studentIdInputSchema).query(({ ctx, input }) =>
    readStudentPendingActions(ctx.db, {
      finance: holdsCapability(ctx.staffUser, CONTRACTS),
      id: input.id,
      now: ctx.now ?? new Date(),
    }),
  ),
  allocate: adminProcedure.input(studentIntakeAllocateSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "enrollment.create",
      work: (database) =>
        allocateIntakeStudent({
          database,
          values: input,
          recordedById: ctx.staffUser.id,
          now: ctx.now ?? new Date(),
        }),
      describe: async (result, database) => ({
        subject: await enrollmentSubject(database, result.enrollmentId),
        deduplicationKey: `enrollment.create:${result.enrollmentId}`,
      }),
    }),
  ),
  intakeOptions: adminProcedure.input(studentIntakeOptionsSchema).query(({ ctx, input }) =>
    studentIntakeOptions(ctx.db, {
      input,
      now: ctx.now ?? new Date(),
      requestId: ctx.requestId,
      userId: ctx.staffUser.id,
    }),
  ),
  enrollNew: intakeProcedure.input(studentIntakeEnrollSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "students.enrollNew",
      options: input.contract ? { timeout: INTAKE_CONTRACT_TIMEOUT_MS } : undefined,
      work: async (database) => {
        const result = await enrollNewStudent({
          database,
          values: input,
          recordedById: ctx.staffUser.id,
          now: ctx.now ?? new Date(),
        });
        await attachDocumentSession(database, {
          sessionId: input.documentSessionId,
          studentId: result.studentId,
          ownerId: ctx.staffUser.id,
        });
        return result;
      },
      describe: async (result, database) => {
        const subject = await studentSubject(database, result.studentId);
        if (result.contractId)
          await recordActivity(database, {
            context: ctx,
            action: "finance.createMonthlyContract",
            details: {
              subject: { type: "contract", id: result.contractId, name: subject.name },
              deduplicationKey: `finance.contract:${result.contractId}`,
            },
          });
        return {
          subject,
          description:
            input.entryPeriod === "NEXT"
              ? futureIntakeDescription(Boolean(input.planId))
              : currentIntakeDescription(Boolean(input.classId)),
          deduplicationKey: `students.enrollNew:${result.studentId}`,
        };
      },
    }),
  ),
  listFilterOptions: adminProcedure
    .input(
      z
        .object({
          kind: z.enum(["class", "teacher"]),
          search: z.string().trim().max(STUDENT_FILTER_OPTION_SEARCH_MAX_LENGTH).default(""),
          ids: z.array(z.string().uuid()).max(FILTER_OPTION_LIMIT).default([]),
        })
        .strict(),
    )
    .query(async ({ ctx, input }) => {
      if (input.kind === "class") {
        const rows = await ctx.db.class.findMany({
          where: {
            deletedAt: null,
            ...(input.ids.length > 0
              ? { id: { in: input.ids } }
              : {
                  id: (await searchIds(ctx.db, { table: "Class", query: input.search })) ?? {},
                }),
          },
          select: { id: true, portalClassName: true },
          orderBy: { portalClassName: "asc" },
          take: FILTER_OPTION_LIMIT,
        });
        return rows.map(({ id, portalClassName }) => ({ id, label: portalClassName }));
      }
      const rows = await ctx.db.user.findMany({
        where: {
          deletedAt: null,
          classesTaught: { some: { deletedAt: null } },
          ...(input.ids.length > 0
            ? { id: { in: input.ids } }
            : { id: (await searchIds(ctx.db, { table: "User", query: input.search })) ?? {} }),
        },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: FILTER_OPTION_LIMIT,
      });
      return rows.map(({ id, name }) => ({ id, label: name }));
    }),
  list: adminProcedure
    .input(studentListInputSchema)
    .output(studentListOutputSchema)
    .query(({ ctx, input }) =>
      listStudents({
        database: ctx.db,
        values: {
          ...input,
          now: ctx.now ?? new Date(),
          staffUserId: ctx.staffUser.id,
          finance: holdsCapability(ctx.staffUser, CONTRACTS),
        },
      }),
    ),
  preview: adminProcedure
    .input(studentIdInputSchema)
    .output(studentListRowSchema)
    .query(({ ctx, input }) =>
      previewStudent({
        database: ctx.db,
        values: {
          id: input.id,
          now: ctx.now ?? new Date(),
          staffUserId: ctx.staffUser.id,
          finance: holdsCapability(ctx.staffUser, CONTRACTS),
        },
      }),
    ),
  pedagogy: adminProcedure
    .input(studentIdInputSchema)
    .query(({ ctx, input }) =>
      readStudentPedagogy({ database: ctx.db, id: input.id, now: ctx.now ?? new Date() }),
    ),
  pedagogyCards: adminProcedure
    .input(studentIdInputSchema)
    .query(({ ctx, input }) =>
      readStudentPedagogyCards({ database: ctx.db, id: input.id, now: ctx.now ?? new Date() }),
    ),
  attendanceHistory: adminProcedure
    .input(
      studentIdInputSchema.extend({
        enrollmentId: z.string().uuid().optional(),
        status: z.enum(["ALL", "PRESENT", "ABSENT", "PENDING", "CANCELLED"]).default("ALL"),
        page: z.number().int().min(1).default(1),
      }),
    )
    .query(({ ctx, input }) =>
      readStudentAttendanceHistory({ ...input, database: ctx.db, now: ctx.now ?? new Date() }),
    ),
  byId: adminProcedure.input(studentIdInputSchema).query(({ ctx, input }) => {
    if ((ctx.client ?? "app") !== "app" || (ctx.staffUser.client ?? "app") !== "app")
      throw new TRPCError({ code: "FORBIDDEN" });
    return readStudentProfile({
      finance: holdsCapability(ctx.staffUser, CONTRACTS),
      database: ctx.db,
      id: input.id,
      now: ctx.now ?? new Date(),
    });
  }),
  search: adminProcedure
    .input(studentSearchInputSchema)
    .query(({ ctx, input }) => searchStudents({ database: ctx.db, values: input })),
  create: adminProcedure.input(studentCreateInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "students.create",
      work: (database) => createStudent({ database, values: input, authorId: ctx.staffUser.id }),
      describe: async (result, database) => ({
        subject: await studentSubject(database, result.id),
        deduplicationKey: `students.create:${result.id}`,
      }),
    }),
  ),
  completeCreation: intakeProcedure.input(studentCompletionInputSchema).mutation(({ ctx, input }) =>
    completeStudent({
      database: ctx.db,
      values: input,
      staffUser: ctx.staffUser,
      now: ctx.now ?? new Date(),
    }),
  ),
  updateContact: adminProcedure
    .input(studentUpdateContactProcedureInputSchema)
    .mutation(({ ctx, input }) =>
      activityTransaction(ctx, {
        action: "students.updateContact",
        work: (database) => updateStudentContact({ database, id: input.id, values: input.input }),
        describe: async (_result, database) => ({
          subject: await studentSubject(database, input.id),
        }),
      }),
    ),
  updateNotes: adminProcedure.input(studentUpdateNotesInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "students.updateNotes",
      work: (database) => updateProfileNote(database, { editorId: ctx.staffUser.id, input }),
      describe: async (_result, database) => ({
        subject: await studentSubject(database, input.id),
      }),
    }),
  ),
  previewDeletion: removalProcedure
    .input(studentIdInputSchema)
    .query(({ ctx, input }) =>
      ctx.db.$transaction(
        (database) =>
          previewStudentDeletion({ database, id: input.id, now: ctx.now ?? new Date() }),
        { isolationLevel: "RepeatableRead" },
      ),
    ),
  delete: removalProcedure.input(studentDeletionSchema).mutation(async ({ ctx, input }) => {
    const { id } = await activityTransaction(ctx, {
      action: "students.delete",
      options: { timeout: REMOVAL_TIMEOUT_MS },
      work: (database) => deleteStudent({ database, values: input, now: ctx.now ?? new Date() }),
      describe: ({ preview }) => ({
        subject: { type: "student", id: input.id, name: preview.studentName },
        description: `${preview.contracts} contrato(s), ${activityMoney(preview.openCharges.cents)} em cobranças abertas e ${preview.classes.length} matrícula(s) saíram das listas. ${input.reason}`,
      }),
    });
    return { id };
  }),
  restore: removalProcedure.input(studentIdInputSchema).mutation(async ({ ctx, input }) => {
    const { id, overCapacity } = await activityTransaction(ctx, {
      action: "students.restore",
      options: { timeout: REMOVAL_TIMEOUT_MS },
      work: (database) => restoreStudent({ database, id: input.id }),
      describe: ({ studentName }) => ({
        subject: { type: "student", id: input.id, name: studentName },
      }),
    });
    return { id, overCapacity };
  }),
  setStatus: adminProcedure.input(studentSetStatusInputSchema).mutation(({ ctx, input }) =>
    activityTransaction(ctx, {
      action: "students.setStatus",
      work: (database) =>
        setStudentStatus({
          database,
          values: input,
          now: ctx.now ?? new Date(),
          staffUserId: ctx.staffUser.id,
        }),
      describe: async (_result, database) => ({
        subject: await studentSubject(database, input.id),
        description: `Situação: ${STUDENT_STATUS_LABELS[input.status]}.`,
      }),
    }),
  ),
});
