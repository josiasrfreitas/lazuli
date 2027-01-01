import { saoPauloDateOnly } from "@lazuli/domain";
import { createServiceLogger, withCheckpoint } from "@lazuli/logging";
import type { Context, StaffUser } from "../trpc/context.js";
import { holdsCapability } from "../trpc/rbac.js";
import { finance, type FinanceModule } from "../finance/index.js";
import { HOME_GROUPS, HOME_PREVIEW_SIZE, homeGroupCapability } from "./home-model.js";
import { readHomePending } from "./home-pending.js";
import { readHomeAgenda } from "./home-schedule.js";
import { homePeriod, readHomeSchool, readBusinessComparison } from "./home-insights.js";
import { readStudentAges, readLeadConversion } from "./home-audience.js";

type HomeSummary = {
  today: string;
  updatedAt: string;
  name: string;
  activeStudents: number;
  studentAges: Awaited<ReturnType<typeof readStudentAges>>["groups"];
  leadConversion: Awaited<ReturnType<typeof readLeadConversion>>;
  school: Awaited<ReturnType<typeof readHomeSchool>>;
  canViewFinance: boolean;
  groups: Awaited<ReturnType<typeof readHomePending>>[];
  agenda: Awaited<ReturnType<typeof readHomeAgenda>>;
};
type HomeContext = {
  database: Context["db"];
  now: Date;
  staffUser: StaffUser;
  month?: string;
  requestId?: string;
};
type Analytics = Awaited<ReturnType<FinanceModule["analytics"]>>;
type Comparison = Awaited<ReturnType<typeof readBusinessComparison>>;
type HomeBusiness = {
  month: string;
  through: string;
  previousThrough: string;
  partial: boolean;
  newContracts: number;
  renewals: number;
  receivedCents: number;
  expectedCents: number;
  overdueCents: number;
  overduePayers: number;
  aging: Analytics["aging"];
  receivedSeries: Comparison["received"];
  previousReceivedCents: number;
  agreements: Comparison["agreements"];
  months: Analytics["months"];
};
const YEAR_LENGTH = 4;
const REPORT_MONTHS = 12;
const CONTRACT_REPORT_MONTHS = 8;
const logger = createServiceLogger("web");
export async function readAdminHome({
  database,
  now,
  staffUser,
  month,
  requestId,
}: HomeContext): Promise<HomeSummary> {
  const requestLogger = logger.child({ request_id: requestId, procedure: "dashboard.home" });
  const today = saoPauloDateOnly(now);
  // A queue of a data class the caller lacks is left out, not returned empty.
  const kinds = HOME_GROUPS.filter((kind) => {
    const capability = homeGroupCapability(kind);
    return capability === null || holdsCapability(staffUser, capability);
  });
  const [groups, agenda, audience, school, leadConversion] = await Promise.all([
    withCheckpoint(requestLogger, {
      checkpoint: "home_groups",
      action: () => readHomeGroups(database, { now, kinds, staffUserId: staffUser.id }),
    }),
    withCheckpoint(requestLogger, {
      checkpoint: "home_agenda",
      action: () => readHomeAgenda(database, now),
    }),
    withCheckpoint(requestLogger, {
      checkpoint: "student_ages",
      action: () => readStudentAges(database, now),
    }),
    withCheckpoint(requestLogger, {
      checkpoint: "home_school",
      action: () => readHomeSchool({ database, now, requestedMonth: month }),
    }),
    withCheckpoint(requestLogger, {
      checkpoint: "lead_conversion",
      action: () => readLeadConversion(database, homePeriod(now, { requestedMonth: month })),
    }),
  ]);
  return {
    today,
    updatedAt: now.toISOString(),
    name: staffUser.name,
    activeStudents: audience.total,
    studentAges: audience.groups,
    leadConversion,
    school,
    // The page reads one flag for the contract queues and for the receipts card, so it is true
    // only for a caller who may see both.
    canViewFinance: holdsCapability(staffUser, "contracts-receivables", "revenue-totals"),
    groups,
    agenda,
  };
}

function readHomeGroups(
  database: Context["db"],
  {
    now,
    kinds,
    staffUserId,
  }: { now: Date; kinds: readonly (typeof HOME_GROUPS)[number][]; staffUserId: string },
): Promise<Awaited<ReturnType<typeof readHomePending>>[]> {
  return Promise.all(
    kinds.map(async (kind) => {
      const records = kind === "lessons" || kind === "appointments";
      const group = await readHomePending(database, {
        kind,
        staffUserId,
        now,
        page: 1,
        pageSize: HOME_PREVIEW_SIZE,
        period: records ? "recent" : "all",
      });
      if (!records) return group;
      const history = await readHomePending(database, {
        kind,
        staffUserId,
        now,
        page: 1,
        pageSize: 1,
        period: "history",
      });
      return {
        ...group,
        historyTotal: history.total,
        ...(history.items[0] ? { historyItem: history.items[0] } : {}),
      };
    }),
  );
}
/** Cash and commercial agreements stay separate; no accounting revenue is inferred. */
export async function readHomeBusiness({
  database,
  now,
  staffUser,
  requestedMonth,
  requestId,
}: {
  database: Context["db"];
  now: Date;
  staffUser: StaffUser;
  requestedMonth?: string | undefined;
  requestId?: string | undefined;
}): Promise<HomeBusiness> {
  const requestLogger = logger.child({ request_id: requestId, procedure: "dashboard.business" });
  const period = homePeriod(now, { requestedMonth, seriesMonths: REPORT_MONTHS });
  const [analytics, comparison] = await Promise.all([
    withCheckpoint(requestLogger, {
      checkpoint: "business_analytics",
      action: () =>
        finance(database, staffUser.id).analytics({
          year: Number(period.month.slice(0, YEAR_LENGTH)),
          months: period.months,
          now,
        }),
    }),
    withCheckpoint(requestLogger, {
      checkpoint: "business_comparison",
      action: () =>
        readBusinessComparison(database, {
          period,
          contractPeriod: homePeriod(now, { requestedMonth, seriesMonths: CONTRACT_REPORT_MONTHS }),
        }),
    }),
  ]);
  const current = analytics.months.find((row) => row.month === period.month)!;
  return {
    month: period.month,
    through: period.through,
    previousThrough: period.previousThrough,
    partial: period.partial,
    newContracts: comparison.newContracts,
    renewals: comparison.renewals,
    receivedCents: current.receivedCents,
    expectedCents: current.expectedCents,
    overdueCents: analytics.overdueCents,
    overduePayers: analytics.overduePayers,
    aging: analytics.aging,
    receivedSeries: comparison.received,
    previousReceivedCents: comparison.previousReceivedCents,
    agreements: comparison.agreements,
    months: analytics.months,
  };
}
