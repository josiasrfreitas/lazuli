import { activeStudents } from "./active-students.js";
import { readLeadOrigins } from "./lead-origins.js";
import { continuityForecast } from "./continuity-forecast.js";
import { exitReasons } from "./exit-reasons.js";
import { reenrollment } from "./reenrollment.js";
import { countActiveStudents, readStudentAges } from "./home-audience.js";
import { readPendingWork } from "./pending-work.js";
import {
  pedagogicalRetentionTeachers,
  pedagogicalRetention,
  pedagogicalPeriods,
} from "./pedagogical-retention.js";
import { pedagogicalDemand } from "./pedagogical-demand.js";
import { pedagogicalIndicators } from "./pedagogical-indicators.js";
import { schoolAttendanceTrend } from "./attendance-trend.js";
import {
  classTickets,
  leadPerformance,
  enrollmentProduction,
  schoolRetention,
  teachingActivity,
  receiptTypes,
  placementDemand,
} from "./operational-analytics.js";
import { z } from "@lazuli/validators";
import { assertCapability } from "../trpc/rbac.js";
import { HOME_GROUPS, homeGroupCapability } from "./home-model.js";
import { readHomePending } from "./home-pending.js";
import { readAdminHome, readHomeBusiness } from "./home.js";
import { adminProcedure, capabilityProcedure, router, teacherProcedure } from "../trpc/init.js";
import { readAdminDashboardMetrics, readTeacherHome } from "./data.js";

import {
  readPendingLessonPage,
  readPendingLessonSummaries,
  readPendingLessons,
} from "./home-lessons.js";
import { finance, readOverdueContracts, withDebtToday } from "../finance/index.js";

const MAX_HOME_PAGE = 100_000;
const MAX_HOME_PAGE_SIZE = 12;
const teacherPerformanceProcedure = capabilityProcedure("teacher-performance");
const homePeriodInput = z
  .object({
    month: z
      .string()
      .regex(/^20\d{2}-(0[1-9]|1[0-2])$/u)
      .optional(),
  })
  .optional();

export const dashboardRouter = router({
  activeStudents: adminProcedure.query(({ ctx }) => activeStudents(ctx.db, ctx.now ?? new Date())),
  reenrollment: adminProcedure.query(({ ctx }) => reenrollment(ctx.db, ctx.now ?? new Date())),
  continuityForecast: adminProcedure.query(({ ctx }) =>
    continuityForecast(ctx.db, ctx.now ?? new Date()),
  ),
  exitReasons: adminProcedure.query(({ ctx }) => exitReasons(ctx.db, ctx.now ?? new Date())),
  pedagogicalPeriods,
  pedagogicalRetention,
  pedagogicalRetentionTeachers,
  pedagogicalDemand,
  pedagogicalIndicators,
  overdueStudents: capabilityProcedure("contracts-receivables").query(({ ctx }) =>
    finance(ctx.db, ctx.staffUser.id).overdueStudents(ctx.now ?? new Date()),
  ),
  weeklyAttendance: schoolAttendanceTrend,
  classTickets,
  leadPerformance,
  enrollmentProduction,
  schoolRetention,
  teachingActivity,
  receiptTypes,
  placementDemand,
  home: adminProcedure.input(homePeriodInput).query(({ ctx, input }) =>
    readAdminHome({
      database: ctx.db,
      now: ctx.now ?? new Date(),
      staffUser: ctx.staffUser,
      ...(ctx.requestId ? { requestId: ctx.requestId } : {}),
      ...(input?.month ? { month: input.month } : {}),
    }),
  ),
  leadOrigins: adminProcedure.query(({ ctx }) => readLeadOrigins(ctx.db, ctx.now ?? new Date())),
  studentAges: adminProcedure.query(({ ctx }) => readStudentAges(ctx.db, ctx.now ?? new Date())),
  activeStudentCount: adminProcedure.query(({ ctx }) => countActiveStudents(ctx.db)),
  pendingWork: adminProcedure.query(({ ctx }) => readPendingWork(ctx)),
  pending: adminProcedure
    .input(
      z.object({
        kind: z.enum(HOME_GROUPS),
        page: z.number().int().min(1).max(MAX_HOME_PAGE).default(1),
        pageSize: z.number().int().min(1).max(MAX_HOME_PAGE_SIZE).default(MAX_HOME_PAGE_SIZE),
        period: z.enum(["all", "recent", "history"]).default("all"),
      }),
    )
    .query(({ ctx, input }) => {
      const capability = homeGroupCapability(input.kind);
      if (capability) assertCapability(ctx.staffUser, capability);
      return readHomePending(ctx.db, {
        ...input,
        staffUserId: ctx.staffUser.id,
        now: ctx.now ?? new Date(),
      });
    }),
  pendingLessons: teacherPerformanceProcedure.query(({ ctx }) =>
    readPendingLessons(ctx.db, ctx.now ?? new Date()),
  ),
  pendingLessonSummaries: teacherPerformanceProcedure.query(({ ctx }) =>
    readPendingLessonSummaries(ctx.db, ctx.now ?? new Date()),
  ),
  pendingLessonPage: teacherPerformanceProcedure
    .input(
      z.object({
        teacherId: z.string().min(1).nullable(),
        page: z.number().int().min(1).max(MAX_HOME_PAGE),
        pageSize: z.number().int().min(1).max(MAX_HOME_PAGE_SIZE),
      }),
    )
    .query(({ ctx, input }) =>
      readPendingLessonPage(ctx.db, { ...input, now: ctx.now ?? new Date() }),
    ),
  overdueContracts: capabilityProcedure("contracts-receivables").query(async ({ ctx }) => {
    const now = ctx.now ?? new Date();
    return withDebtToday(ctx.db, { rows: await readOverdueContracts(ctx.db, now), now });
  }),
  business: capabilityProcedure("revenue-totals")
    .input(homePeriodInput)
    .query(({ ctx, input }) =>
      readHomeBusiness({
        database: ctx.db,
        now: ctx.now ?? new Date(),
        staffUser: ctx.staffUser,
        requestedMonth: input?.month,
        requestId: ctx.requestId,
      }),
    ),
  adminMetrics: adminProcedure.query(({ ctx }) =>
    readAdminDashboardMetrics({ database: ctx.db, now: ctx.now ?? new Date() }),
  ),
  teacherHome: teacherProcedure.query(({ ctx }) =>
    readTeacherHome({
      database: ctx.db,
      staffUser: ctx.staffUser,
      now: ctx.now ?? new Date(),
    }),
  ),
});
