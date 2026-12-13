import assert from "node:assert/strict";
import { it } from "node:test";

import { dailyAllowance } from "../../src/chat/allowance.js";
import {
  CHAT_WINDOW_MS,
  chatLimitState,
  saoPauloWeekBounds,
  type ChatLimitState,
  type CostedChatRun,
} from "../../src/chat/limits.js";

const HOUR_MS = 3_600_000;
const NOW = new Date("2026-12-16T15:00:00Z"); // Wednesday, 12:00 in São Paulo.
const SETTINGS = { windowLimitTokens: 1000, weeklyLimitTokens: 10_000 };

function run(tokens: number, startedHoursAgo: number): CostedChatRun {
  return {
    createdAt: NOW,
    windowStartedAt: new Date(NOW.getTime() - startedHoursAgo * HOUR_MS),
    tokens,
    costUsd: tokens / 1_000_000,
  };
}

function state(
  runs: CostedChatRun[],
  options: { now?: Date; exempt?: boolean } = {},
): ChatLimitState {
  return chatLimitState({
    runs,
    settings: SETTINGS,
    now: options.now ?? NOW,
    exempt: options.exempt ?? false,
  });
}

void it("blocks the 5-hour window at and over its limit, and says when it renews", () => {
  const under = state([run(600, 1), run(399, 1)]);
  assert.equal(under.blockedBy, null);
  assert.equal(under.window.usedTokens, 999);

  const atLimit = state([run(600, 1), run(400, 1)]);
  assert.equal(atLimit.blockedBy, "window");
  assert.deepEqual(atLimit.window.resetsAt, new Date(NOW.getTime() - HOUR_MS + CHAT_WINDOW_MS));
  assert.equal(atLimit.window.fraction, 1);

  const over = state([run(1001, 2)]);
  assert.equal(over.blockedBy, "window");
  assert.equal(over.window.fraction, 1.001);
});

void it("opens a new 5-hour window with the next question after the last one expired", () => {
  const expired = state([{ ...run(5000, 6), createdAt: new Date(NOW.getTime() - 6 * HOUR_MS) }]);
  assert.equal(expired.window.usedTokens, 0);
  assert.equal(expired.window.resetsAt, null);
  assert.equal(expired.blockedBy, null);
  assert.deepEqual(expired.nextWindowStartedAt, NOW);
  // The week still counts what the expired window spent.
  assert.equal(expired.week.usedTokens, 5000);

  const open = state([run(10, 4)]);
  assert.deepEqual(open.nextWindowStartedAt, new Date(NOW.getTime() - 4 * HOUR_MS));
});

void it("counts the week from Monday 00:00 in São Paulo", () => {
  const mondayMidnight = new Date("2026-12-14T03:00:00Z");
  assert.deepEqual(saoPauloWeekBounds(NOW), {
    start: mondayMidnight,
    end: new Date("2026-12-21T03:00:00Z"),
  });
  // Sunday 23:59 in São Paulo belongs to the previous week.
  const sundayNight = new Date("2026-12-14T02:59:00Z");
  const lateRun: CostedChatRun = {
    createdAt: sundayNight,
    windowStartedAt: new Date(sundayNight.getTime() - 10 * HOUR_MS),
    tokens: 10_000,
    costUsd: null,
  };
  const onSunday = state([lateRun], { now: new Date("2026-12-14T02:59:30Z") });
  assert.equal(onSunday.blockedBy, "week");
  assert.deepEqual(onSunday.week.resetsAt, mondayMidnight);

  const onMonday = state([lateRun], { now: mondayMidnight });
  assert.equal(onMonday.week.usedTokens, 0);
  assert.equal(onMonday.blockedBy, null);
});

void it("measures a SYSTEM_ADMIN without blocking, and names the week when both limits are hit", () => {
  const runs = [run(20_000, 1)];
  assert.equal(state(runs).blockedBy, "week");
  const exempt = state(runs, { exempt: true });
  assert.equal(exempt.blockedBy, null);
  assert.equal(exempt.window.reached, true);
  assert.equal(exempt.week.reached, true);
  assert.equal(exempt.week.estimatedCostUsd, 0.02);
});

const PRICES = {
  inputUsdPerMillion: { toString: () => "0.1" },
  cachedInputUsdPerMillion: { toString: () => "0.01" },
  outputUsdPerMillion: { toString: () => "0.5" },
};

function allowanceRun(
  modelId: string,
  inputTokens: number,
): Parameters<typeof dailyAllowance>[0]["runs"][number] {
  return {
    modelId,
    inputTokens,
    outputTokens: 0,
    cachedInputTokens: null,
    serviceTier: null,
    ...PRICES,
  };
}

void it("marks the complimentary allowance as passed from the first run that crosses it", () => {
  const settings = { complimentaryLargerDailyTokens: 1000, complimentarySmallerDailyTokens: 5000 };
  const within = dailyAllowance({
    runs: [allowanceRun("gpt-6-luna", 600), allowanceRun("gpt-6-luna", 400)],
    settings,
    now: NOW,
  });
  assert.deepEqual(within.groups[0], {
    group: "larger",
    usedTokens: 1000,
    dailyTokens: 1000,
    usedCostUsd: 0.0001,
    over: false,
    excessCostUsd: 0,
  });

  const crossed = dailyAllowance({
    runs: [
      allowanceRun("gpt-6-luna", 600),
      allowanceRun("gpt-6-luna", 600),
      allowanceRun("gpt-6.1-terra", 2000),
    ],
    settings,
    now: NOW,
  });
  assert.equal(crossed.utcDay, "2026-12-16");
  assert.equal(crossed.groups[0]?.over, true);
  // The crossing run is billed in full: 600 input tokens at $0.10 per 1M.
  assert.equal(crossed.groups[0]?.excessCostUsd, 0.00006);
  // gpt-6.1-terra is in no group: always charged.
  assert.equal(crossed.charged.usedTokens, 2000);
  assert.equal(crossed.groups[1]?.usedTokens, 0);
});
