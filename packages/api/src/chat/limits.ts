import { checkedCost } from "./models.js";
import {
  saoPauloMonthInstantBounds,
  saoPauloDateOnly,
  saoPauloMidnightToInstant,
} from "@lazuli/domain";

import type { ChatSettingsValues } from "./settings.js";
const DAYS_PER_WEEK = 7;
const MONDAY_OFFSET = 6;
const DATE_PARTS = 3;

export type CostedChatRun = {
  modelId?: string;
  createdAt: Date;
  staffUserId: string;
  costUsd: number;
};
type Meter = { fraction: number; reached: boolean; resetsAt: string };
type Amount = { estimatedCostUsd: number; limitUsd: number };
export type ChatLimitState = {
  week: Meter;
  month: Meter;
  blockedBy: "month" | "week" | null;
  exempt: boolean;
  amounts: { people: number; shareUsd: number; ownMonthUsd: number; month: Amount; week: Amount };
};
function sumCost(runs: CostedChatRun[]): number {
  let sum = 0;
  for (const run of runs) sum += checkedCost(run.costUsd);
  return checkedCost(sum);
}
/** Monday 00:00 in São Paulo of the week holding `now`, and the next Monday 00:00. */
export function saoPauloWeekBounds(now: Date): { start: Date; end: Date } {
  const [year, month, day] = saoPauloDateOnly(now).split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined)
    throw new Error(`Expected ${DATE_PARTS} date parts`);
  const monthIndex = month - 1;
  const sinceMonday =
    (new Date(Date.UTC(year, monthIndex, day)).getUTCDay() + MONDAY_OFFSET) % DAYS_PER_WEEK;
  const mondayDay = day - sinceMonday;
  return {
    start: saoPauloMidnightToInstant({ year, monthIndex, day: mondayDay }),
    end: saoPauloMidnightToInstant({ year, monthIndex, day: mondayDay + DAYS_PER_WEEK }),
  };
}

const MONTH_LENGTH = 7;
export function chatLimitState(input: {
  settings: ChatSettingsValues;
  people: number;
  now: Date;
  runs: CostedChatRun[];
  staffUserId: string;
  exempt: boolean;
}): ChatLimitState {
  const { settings, people, now, runs, staffUserId, exempt } = input;
  const month = saoPauloMonthInstantBounds(now);
  const week = saoPauloWeekBounds(now);
  const days = Number(
    saoPauloDateOnly(new Date(month.endExclusiveInstant.getTime() - 1))
      .split("-")
      .at(-1),
  );
  const poolUsd =
    settings.overrideMonth === saoPauloDateOnly(now).slice(0, MONTH_LENGTH)
      ? (settings.overridePoolUsd ?? settings.monthlyPoolUsd)
      : settings.monthlyPoolUsd;
  const shareUsd = people === 0 ? 0 : poolUsd / people;
  const weeklyLimitUsd = (shareUsd * DAYS_PER_WEEK) / days;
  const monthly = runs.filter(
    (run) => run.createdAt >= month.startInstant && run.createdAt < month.endExclusiveInstant,
  );
  const schoolUsd = sumCost(monthly);
  const ownMonthUsd = sumCost(monthly.filter((run) => run.staffUserId === staffUserId));
  const weeklyUsd = sumCost(
    runs.filter(
      (run) =>
        run.staffUserId === staffUserId && run.createdAt >= week.start && run.createdAt < week.end,
    ),
  );
  const monthAmount = { estimatedCostUsd: schoolUsd, limitUsd: poolUsd };
  const weekAmount = { estimatedCostUsd: weeklyUsd, limitUsd: weeklyLimitUsd };
  const school = meter(monthAmount, month.endExclusiveInstant);
  const personal = meter(weekAmount, week.end);
  let blockedBy: "month" | "week" | null = null;
  if (!exempt && personal.reached) blockedBy = "week";
  if (school.reached) blockedBy = "month";
  return {
    week: personal,
    month: school,
    blockedBy,
    exempt,
    amounts: {
      people,
      shareUsd,
      ownMonthUsd,
      month: monthAmount,
      week: weekAmount,
    },
  };
}

function meter({ estimatedCostUsd: used, limitUsd: limit }: Amount, end: Date): Meter {
  return {
    fraction: limit > 0 ? Math.min(used / limit, 1) : 1,
    reached: used >= limit,
    resetsAt: end.toISOString(),
  };
}
