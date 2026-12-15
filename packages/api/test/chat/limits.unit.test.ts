import { admissionLimit } from "../../src/chat/budget.js";
import assert from "node:assert/strict";
import { it } from "node:test";

import { dailyAllowance } from "../../src/chat/allowance.js";
import { chatLimitState } from "../../src/chat/limits.js";
import { DEFAULT_CHAT_SETTINGS } from "../../src/chat/settings.js";
const NOW = new Date("2026-12-16T15:00:00Z");
const staffUserId = "person";
const spent = new Date("2026-11-30T02:59:59Z");
const monday = new Date("2026-11-30T03:00:00Z");
function state(now: Date, people: number): ReturnType<typeof chatLimitState> {
  return chatLimitState({
    settings: DEFAULT_CHAT_SETTINGS,
    now,
    people,
    staffUserId,
    exempt: false,
    runs: [spent, monday].map((createdAt) => ({ createdAt, staffUserId, costUsd: 1 })),
  });
}
void it("changes the weekly share with access, month length and override", () => {
  assert.equal(state(NOW, 0).amounts.week.limitUsd, 0);
  assert.equal(state(NOW, 1).amounts.shareUsd, 75);
  for (const people of [4, 13])
    assert.equal(state(NOW, people).amounts.week.limitUsd, ((75 / people) * 7) / 31);
  assert.equal(state(monday, 1).amounts.week.limitUsd, (100 * 7) / 30);
});
void it("resets Monday and the first at São Paulo midnight independently", () => {
  assert.equal(state(spent, 1).week.resetsAt, monday.toISOString());
  assert.equal(state(monday, 1).amounts.week.estimatedCostUsd, 1);
  assert.equal(state(new Date("2026-12-01T02:59:59Z"), 1).amounts.month.estimatedCostUsd, 2);
  const december = state(new Date("2026-12-01T03:00:00Z"), 1);
  assert.equal(december.amounts.month.estimatedCostUsd, 0);
  assert.equal(december.amounts.week.estimatedCostUsd, 1);
  assert.equal(december.month.resetsAt, "2027-01-01T03:00:00.000Z");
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
    cacheWriteTokens: null,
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
  assert.deepEqual(
    dailyAllowance({
      settings,
      now: NOW,
      runs: [allowanceRun("gpt-6-luna", 1000), allowanceRun("claude-opus-5-5", 2000)],
    }),
    within,
  );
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

void it("enforces the school stop even for SYSTEM_ADMIN", () => {
  const limits = chatLimitState({
    settings: DEFAULT_CHAT_SETTINGS,
    people: 1,
    now: NOW,
    staffUserId,
    exempt: true,
    runs: [{ createdAt: NOW, staffUserId, costUsd: 75 }],
  });
  assert.equal(limits.blockedBy, "month");
});
void it("bounds monthly budgets and daily allowances and excludes the teaching role", async () => {
  const { chatSettingsInputSchema, mayUseChat } = await import("../../src/chat/settings.js");
  for (const field of [
    { monthlyPoolUsd: 0 },
    { monthlyPoolUsd: 1000.01 },
    { monthlyPoolUsd: 9_999_999_999 },
    { overridePoolUsd: 1000.01 },
    { complimentaryLargerDailyTokens: 100_000_001 },
    { complimentarySmallerDailyTokens: 1_000_000_000 },
    { allowedRoles: ["TEACHER"] },
    { updatedAt: undefined },
  ]) {
    assert.equal(
      chatSettingsInputSchema.safeParse({ ...DEFAULT_CHAT_SETTINGS, updatedAt: null, ...field })
        .success,
      false,
      JSON.stringify(field),
    );
  }
  assert.ok(
    chatSettingsInputSchema.safeParse({
      ...DEFAULT_CHAT_SETTINGS,
      updatedAt: null,
      monthlyPoolUsd: 1000,
      overridePoolUsd: 1000,
      complimentaryLargerDailyTokens: 100_000_000,
    }).success,
  );
  assert.equal(
    mayUseChat(
      { allowedUserIds: [staffUserId] },
      { id: staffUserId, role: "TEACHER", isEnabled: true },
    ),
    false,
  );
});

void it("refuses a maximum beyond the weekly remainder unless personally exempt", () => {
  const stateNow = state(NOW, 4);
  const maximum = stateNow.amounts.week.limitUsd + 0.01;
  assert.equal(admissionLimit(stateNow, maximum)?.blockedBy, "week");
  assert.equal(admissionLimit({ ...stateNow, exempt: true }, maximum), null);
  assert.equal(admissionLimit({ ...stateNow, exempt: true }, 76)?.blockedBy, "month");
});

void it("rejects negative costs instead of crediting a weekly or monthly budget", () => {
  assert.throws(
    () =>
      chatLimitState({
        settings: DEFAULT_CHAT_SETTINGS,
        now: NOW,
        people: 1,
        staffUserId,
        exempt: false,
        runs: [{ createdAt: NOW, staffUserId, costUsd: -1 }],
      }),
    RangeError,
  );
});
