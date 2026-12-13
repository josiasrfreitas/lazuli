import {
  saoPauloMonthInstantBounds,
  saoPauloDateOnly,
  saoPauloMidnightToInstant,
} from "@lazuli/domain";

import type { ChatSettingsValues } from "./settings.js";
const DAYS_PER_WEEK = 7;
const MONDAY_OFFSET = 6;
const DATE_PARTS = 3;

export type CostedChatRun = { createdAt: Date; staffUserId: string; costUsd: number };
export type ChatLimitState = ReturnType<typeof chatLimitState>;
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
}) {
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
  let schoolUsd = 0;
  let ownMonthUsd = 0;
  let weeklyUsd = 0;
  for (const run of runs) {
    const own = run.staffUserId === staffUserId;
    if (run.createdAt >= month.startInstant && run.createdAt < month.endExclusiveInstant) {
      schoolUsd += run.costUsd;
      if (own) ownMonthUsd += run.costUsd;
    }
    if (own && run.createdAt >= week.start && run.createdAt < week.end) weeklyUsd += run.costUsd;
  }
  const school = meter(schoolUsd, poolUsd, month.endExclusiveInstant);
  const personal = meter(weeklyUsd, weeklyLimitUsd, week.end);
  let blockedBy: "month" | "week" | null = null;
  if (!exempt && personal.reached) blockedBy = "week";
  if (!exempt && school.reached) blockedBy = "month";
  return {
    week: personal,
    month: school,
    blockedBy,
    exempt,
    amounts: {
      people,
      shareUsd,
      ownMonthUsd,
      month: { estimatedCostUsd: schoolUsd, limitUsd: poolUsd },
      week: { estimatedCostUsd: weeklyUsd, limitUsd: weeklyLimitUsd },
    },
  };
}

function meter(used: number, limit: number, end: Date) {
  return {
    fraction: limit > 0 ? Math.min(used / limit, 1) : 1,
    reached: used >= limit,
    resetsAt: end.toISOString(),
  };
}
