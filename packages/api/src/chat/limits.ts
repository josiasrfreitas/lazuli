import { saoPauloDateOnly, saoPauloMidnightToInstant } from "@lazuli/domain";

/**
 * Per-person usage limits of the chat, in tokens (input plus output, as recorded on each usage
 * row; money is not the unit while the provider's complimentary daily tokens cover the calls).
 * Both are derived from the stored usage rows, without counters:
 *
 * - **5-hour window.** The first question when no window is open opens one; every run inside it
 *   counts against the window limit, and the next question after it expires opens a new one. Each
 *   usage row stores the start of the window it counted against (`windowStartedAt`): deriving the
 *   windows from timestamps alone would need the whole chain of earlier windows, since where one
 *   window starts depends on where the previous one ended.
 * - **Week.** The calendar week in `America/Sao_Paulo`, Monday 00:00 to the next Monday 00:00.
 *
 * A limit is reached when the amount used is at or above it. A SYSTEM_ADMIN is measured the same
 * way but never blocked.
 */
const WINDOW_HOURS = 5;
const MILLISECONDS_PER_HOUR = 3_600_000;
export const CHAT_WINDOW_MS = WINDOW_HOURS * MILLISECONDS_PER_HOUR;
const DAYS_PER_WEEK = 7;
const MONDAY_OFFSET = 6;
const DATE_PARTS = 3;

export type ChatLimitSettings = { windowLimitTokens: number; weeklyLimitTokens: number };

/** A usage row reduced to what the limits read. The cost is informational; null when unpriced. */
export type CostedChatRun = {
  createdAt: Date;
  windowStartedAt: Date;
  tokens: number;
  costUsd: number | null;
};

export type ChatLimitName = "window" | "week";

export type ChatLimitMeter = {
  usedTokens: number;
  limitTokens: number;
  /** What the used tokens would cost at their stored prices; runs without a price add nothing. */
  estimatedCostUsd: number;
  /** Used over limit, not capped at 1; 1 when the limit is zero. */
  fraction: number;
  reached: boolean;
  /** When the meter starts again from zero; null for a window that is not open yet. */
  resetsAt: Date | null;
};

export type ChatLimitState = {
  window: ChatLimitMeter;
  week: ChatLimitMeter;
  /** The limit that refuses the next question; always null for an exempt person. */
  blockedBy: ChatLimitName | null;
  exempt: boolean;
  /** Start of the window the next run counts against: the open one, or now for a new one. */
  nextWindowStartedAt: Date;
};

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

/** The earliest instant whose runs can affect the state at `now`. */
export function chatLimitHorizon(now: Date): Date {
  const weekStart = saoPauloWeekBounds(now).start;
  const windowHorizon = new Date(now.getTime() - CHAT_WINDOW_MS);
  return weekStart < windowHorizon ? weekStart : windowHorizon;
}

function meter(input: {
  runs: CostedChatRun[];
  limitTokens: number;
  resetsAt: Date | null;
}): ChatLimitMeter {
  const { runs, limitTokens, resetsAt } = input;
  const usedTokens = runs.reduce((total, run) => total + run.tokens, 0);
  return {
    usedTokens,
    limitTokens,
    estimatedCostUsd: runs.reduce((total, run) => total + (run.costUsd ?? 0), 0),
    fraction: limitTokens > 0 ? usedTokens / limitTokens : 1,
    reached: usedTokens >= limitTokens,
    resetsAt,
  };
}

/** The limits of one person at `now`, from their runs since {@link chatLimitHorizon}. */
export function chatLimitState(input: {
  runs: CostedChatRun[];
  settings: ChatLimitSettings;
  now: Date;
  exempt: boolean;
}): ChatLimitState {
  const { runs, settings, now, exempt } = input;
  const nowMs = now.getTime();
  const openStarts = runs
    .map((run) => run.windowStartedAt.getTime())
    .filter((start) => start <= nowMs && start + CHAT_WINDOW_MS > nowMs);
  const openStart = openStarts.length === 0 ? null : Math.max(...openStarts);
  const week = saoPauloWeekBounds(now);

  const windowMeter = meter({
    runs: runs.filter((run) => run.windowStartedAt.getTime() === openStart),
    limitTokens: settings.windowLimitTokens,
    resetsAt: openStart === null ? null : new Date(openStart + CHAT_WINDOW_MS),
  });
  // A window that is not open has nothing spent in it yet, so it cannot be reached.
  const windowState =
    openStart === null ? { ...windowMeter, reached: settings.windowLimitTokens <= 0 } : windowMeter;
  const weekMeter = meter({
    runs: runs.filter((run) => run.createdAt >= week.start && run.createdAt < week.end),
    limitTokens: settings.weeklyLimitTokens,
    resetsAt: week.end,
  });

  return {
    window: windowState,
    week: weekMeter,
    // The week is named first when both are reached: it is the one that lasts longer.
    blockedBy: exempt ? null : reachedLimit(weekMeter, windowState),
    exempt,
    nextWindowStartedAt: openStart === null ? now : new Date(openStart),
  };
}

function reachedLimit(week: ChatLimitMeter, window: ChatLimitMeter): ChatLimitName | null {
  if (week.reached) return "week";
  return window.reached ? "window" : null;
}
