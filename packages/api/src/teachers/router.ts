import { requireEmployeeEditor } from "../employees/read.js";
import { teacherListScores } from "./list-scores.js";
import { teacherMetrics } from "./metrics.js";
import { teacherUploadsRouter } from "./upload-sessions.js";
import { listTeacherFiles } from "./files.js";
import { TRPCError } from "@trpc/server";
import type { Prisma } from "@lazuli/db";
import { saoPauloDateOnly } from "@lazuli/domain";
import {
  z,
  civilDateSchema,
  teacherCreateInputSchema,
  teacherUpdateInputSchema,
  teacherListInputSchema,
  teacherIdInputSchema,
  teacherWeekInputSchema,
  teacherDepartureInputSchema,
  classTeacherAssignInputSchema,
  classSubstituteInputSchema,
} from "@lazuli/validators";
import { adminProcedure, capabilityProcedure, router } from "../trpc/init.js";
import type { Context, StaffUser } from "../trpc/context.js";
import { activityTransaction, type ActivityDetails } from "../activity/record.js";
import { teacherSubject, classSubject } from "../activity/subjects.js";
import type { ActivityAction } from "../activity/catalog.js";
import { assignClassTeacher, createTeacher, updateTeacher, substituteMeeting } from "./commands.js";
import { departurePreview, scheduleDeparture } from "./departure.js";
import {
  listTeachers,
  readTeacher,
  teacherOptions,
  uncoveredMeetings,
  teacherClasses,
  teacherCurrentCohort,
} from "./read.js";
import { teacherAgenda } from "./agenda.js";
import { teacherDirectory } from "./directory.js";
import { teacherWeek } from "./schedule.js";
import { teacherMonthlyHours } from "./monthly-hours.js";
import { teacherNextLessons } from "./next-lessons.js";
import { lockTeacher } from "./availability.js";
const MAX_PAGE_SIZE = 100;
const DEFAULT_CLASS_PAGE_SIZE = 25;
const MAX_SEARCH_LENGTH = 80;
const DAYS_AFTER_MONDAY = 6;
const DAYS_PER_WEEK = 7;
const ISO_DATE_LENGTH = 10;
const DEFAULT_PAGE_SIZE = 25;

async function command<T>(
  context: { db: Context["db"]; staffUser: StaffUser; now?: Date | undefined },
  options: {
    action: ActivityAction;
    work: (tx: Prisma.TransactionClient) => Promise<T>;
    describe: (result: T, database: Prisma.TransactionClient) => Promise<ActivityDetails>;
  },
): Promise<T> {
  const { action, work, describe } = options;

  try {
    return await activityTransaction(context, {
      action,
      work: async (tx) => {
        await lockTeacher(tx, "");
        return work(tx);
      },
      describe,
      options: { timeout: 15_000 },
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      throw new TRPCError({
        code: "CONFLICT",
        message: "Este cadastro ou esta atribuição já existe. Atualize os dados e tente novamente.",
      });
    }
    throw error;
  }
}

/*
 * Names, classes and schedules stay open to every administrative profile. Registration data and
 * staff administration require `staff-records`; metrics of one teacher, `teacher-performance`.
 */
const staffRecordsProcedure = capabilityProcedure("staff-records");
const performanceProcedure = capabilityProcedure("teacher-performance");

export const teachersRouter = router({
  listScores: performanceProcedure
    .input(z.object({ ids: z.array(z.string().uuid()).max(MAX_PAGE_SIZE) }))
    .query(({ ctx, input }) =>
      teacherListScores(ctx.db, { ids: input.ids, now: ctx.now ?? new Date() }),
    ),
  metrics: performanceProcedure
    .input(teacherIdInputSchema)
    .query(({ ctx, input }) =>
      teacherMetrics(ctx.db, { teacherId: input.id, now: ctx.now ?? new Date() }),
    ),
  monthlyHours: performanceProcedure.input(teacherIdInputSchema).query(async ({ ctx, input }) => {
    await readTeacher(ctx.db, input.id);
    const hours = await teacherMonthlyHours(ctx.db, {
      teacherIds: [input.id],
      now: ctx.now ?? new Date(),
    });
    return hours.get(input.id) ?? { plannedMinutes: 0, completedMinutes: 0 };
  }),
  uploads: teacherUploadsRouter,
  files: staffRecordsProcedure
    .input(teacherIdInputSchema)
    .query(({ ctx, input }) => listTeacherFiles(ctx, input.id)),
  classes: adminProcedure
    .input(
      z.object({
        id: z.string().uuid(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_CLASS_PAGE_SIZE),
      }),
    )
    .query(({ ctx, input }) =>
      teacherClasses({ database: ctx.db, input, now: ctx.now ?? new Date() }),
    ),
  list: staffRecordsProcedure
    .input(teacherListInputSchema)
    .query(({ ctx, input }) =>
      listTeachers({ database: ctx.db, input, now: ctx.now ?? new Date() }),
    ),
  // The list carries this profile. The class tab can request the cohort separately with byId.
  profile: staffRecordsProcedure.input(teacherIdInputSchema).query(async ({ ctx, input }) => ({
    ...(await readTeacher(ctx.db, input.id)),
    today: saoPauloDateOnly(ctx.now ?? new Date()),
  })),
  byId: staffRecordsProcedure.input(teacherIdInputSchema).query(async ({ ctx, input }) => {
    const now = ctx.now ?? new Date();
    const [teacher, cohort] = await Promise.all([
      readTeacher(ctx.db, input.id),
      teacherCurrentCohort({ database: ctx.db, teacherId: input.id, now }),
    ]);
    return { ...teacher, today: saoPauloDateOnly(now), ...cohort };
  }),
  // Names, current classes and schedule only, for profiles without the teacher record.
  directory: adminProcedure
    .input(
      z
        .object({
          search: z.string().trim().max(MAX_SEARCH_LENGTH).default(""),
          page: z.number().int().min(1).default(1),
          pageSize: z.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
        })
        .strict(),
    )
    .query(({ ctx, input }) =>
      teacherDirectory({ database: ctx.db, input, now: ctx.now ?? new Date() }),
    ),
  options: adminProcedure
    .input(
      z.object({ date: civilDateSchema, search: z.string().max(MAX_SEARCH_LENGTH).default("") }),
    )
    .query(({ ctx, input }) =>
      teacherOptions({ database: ctx.db, date: input.date, search: input.search }),
    ),
  create: staffRecordsProcedure.input(teacherCreateInputSchema).mutation(({ ctx, input }) =>
    command(ctx, {
      action: "teachers.create",
      work: (database) =>
        createTeacher({
          database,
          values: input,
          actorRole: ctx.staffUser.role,
          actorId: ctx.staffUser.id,
        }),
      describe: async (result, database) => ({
        subject: await teacherSubject(database, result.id),
        deduplicationKey: `teachers.create:${result.id}`,
      }),
    }),
  ),
  update: staffRecordsProcedure.input(teacherUpdateInputSchema).mutation(({ ctx, input }) =>
    command(ctx, {
      action: "teachers.update",
      work: (database) =>
        updateTeacher({
          database,
          values: input,
          actorRole: ctx.staffUser.role,
          actorId: ctx.staffUser.id,
        }),
      describe: async (_result, database) => ({
        subject: await teacherSubject(database, input.id),
        description: input.isEnabled
          ? "Acesso ao sistema habilitado."
          : "Acesso ao sistema desabilitado.",
      }),
    }),
  ),
  agenda: adminProcedure.input(teacherIdInputSchema).query(async ({ ctx, input }) => {
    await readTeacher(ctx.db, input.id);
    return teacherAgenda({ database: ctx.db, teacherId: input.id, now: ctx.now ?? new Date() });
  }),
  week: adminProcedure.input(teacherWeekInputSchema).query(async ({ ctx, input }) => {
    await readTeacher(ctx.db, input.id);
    const anchor = new Date(input.week);
    anchor.setUTCDate(
      anchor.getUTCDate() - ((anchor.getUTCDay() + DAYS_AFTER_MONDAY) % DAYS_PER_WEEK),
    );
    return teacherWeek({
      database: ctx.db,
      teacherId: input.id,
      week: anchor.toISOString().slice(0, ISO_DATE_LENGTH),
      now: ctx.now ?? new Date(),
    });
  }),
  nextLessons: adminProcedure.input(teacherIdInputSchema).query(async ({ ctx, input }) => {
    await readTeacher(ctx.db, input.id);
    return teacherNextLessons(ctx.db, { teacherId: input.id, now: ctx.now ?? new Date() });
  }),
  uncovered: adminProcedure
    .input(
      z.object({
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
      }),
    )
    .query(({ ctx, input }) =>
      uncoveredMeetings({ database: ctx.db, input, now: ctx.now ?? new Date() }),
    ),
  previewDeparture: staffRecordsProcedure
    .input(teacherDepartureInputSchema)
    .query(({ ctx, input }) =>
      departurePreview({
        database: ctx.db,
        teacherId: input.id,
        effectiveDate: input.effectiveDate,
        now: ctx.now ?? new Date(),
      }),
    ),
  depart: staffRecordsProcedure
    .input(teacherDepartureInputSchema.extend({ token: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      command(ctx, {
        action: "teachers.depart",
        work: async (database) => {
          const target = await readTeacher(database, input.id);
          requireEmployeeEditor(target.role, ctx.staffUser.role);
          return scheduleDeparture({
            database,
            teacherId: input.id,
            effectiveDate: input.effectiveDate,
            token: input.token,
            recordedById: ctx.staffUser.id,
            now: ctx.now ?? new Date(),
          });
        },
        describe: async (_result, database) => ({
          subject: await teacherSubject(database, input.id),
          description: `Saída em ${input.effectiveDate.split("-").toReversed().join("/")}.`,
        }),
      }),
    ),
  substitute: adminProcedure.input(classSubstituteInputSchema).mutation(({ ctx, input }) =>
    command(ctx, {
      action: "teachers.substitute",
      work: (database) =>
        substituteMeeting({
          database,
          classId: input.classId,
          slotId: input.scheduleSlotId ?? null,
          sessionId: input.classSessionId ?? null,
          date: input.date,
          teacherId: input.teacherId,
          recordedById: ctx.staffUser.id,
          now: ctx.now ?? new Date(),
        }),
      describe: async (_result, database) => ({
        subject: await classSubject(database, input.classId),
        description: `Substituição em ${input.date.split("-").toReversed().join("/")}.`,
      }),
    }),
  ),
  assignClass: adminProcedure.input(classTeacherAssignInputSchema).mutation(({ ctx, input }) =>
    command(ctx, {
      action: "teachers.assignClass",
      work: (database) =>
        assignClassTeacher({
          database,
          ...input,
          recordedById: ctx.staffUser.id,
          now: ctx.now ?? new Date(),
        }),
      describe: async (_result, database) => {
        const subject = await classSubject(database, input.classId);
        const teacher = await teacherSubject(database, input.teacherId);
        return { subject, description: `Docente: ${teacher.name}.` };
      },
    }),
  ),
});
