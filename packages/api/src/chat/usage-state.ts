import type { StaffUser } from "../trpc/context.js";
import { chatLimitHorizon, chatLimitState, type ChatLimitMeter } from "./limits.js";
import { activeChatPlan } from "./settings.js";
import type { ChatStore } from "./store.js";

/** What the person sees of one limit: a proportion and when it renews, never an amount. */
export type ChatUsageMeterView = {
  /** Used over the limit, capped at 1. */
  fraction: number;
  reached: boolean;
  /** ISO instant; null for a 5-hour window not open yet (it opens with the next question). */
  resetsAt: string | null;
};

/** The amounts behind a meter, sent to a SYSTEM_ADMIN only. */
export type ChatUsageMeterAmounts = {
  usedTokens: number;
  limitTokens: number;
  estimatedCostUsd: number;
};

export type ChatOwnUsage = {
  window: ChatUsageMeterView;
  week: ChatUsageMeterView;
  blockedBy: "window" | "week" | null;
  /** True for a SYSTEM_ADMIN: measured, never blocked. */
  exempt: boolean;
  /** The school's active plan, by name only: its limits are amounts, which stay with the server. */
  plan: { key: string; label: string };
  /** Present only for a SYSTEM_ADMIN: a regular person never receives tokens or money. */
  amounts?: { window: ChatUsageMeterAmounts; week: ChatUsageMeterAmounts };
};

function view(meter: ChatLimitMeter): ChatUsageMeterView {
  return {
    fraction: Math.min(meter.fraction, 1),
    reached: meter.reached,
    resetsAt: meter.resetsAt?.toISOString() ?? null,
  };
}

function amounts(meter: ChatLimitMeter): ChatUsageMeterAmounts {
  return {
    usedTokens: meter.usedTokens,
    limitTokens: meter.limitTokens,
    estimatedCostUsd: meter.estimatedCostUsd,
  };
}

/** The calling person's own limits, shaped for the person-facing usage meters. */
export async function readOwnUsage(input: {
  store: ChatStore;
  staffUser: Pick<StaffUser, "id" | "role">;
  now: Date;
}): Promise<ChatOwnUsage> {
  const { store, staffUser, now } = input;
  const exempt = staffUser.role === "SYSTEM_ADMIN";
  const plan = activeChatPlan(await store.readSettings());
  const state = chatLimitState({
    runs: await store.limitRuns(staffUser.id, chatLimitHorizon(now)),
    settings: plan,
    now,
    exempt,
  });
  const own: ChatOwnUsage = {
    window: view(state.window),
    week: view(state.week),
    blockedBy: state.blockedBy,
    exempt,
    plan: { key: plan.key, label: plan.label },
  };
  return exempt
    ? { ...own, amounts: { window: amounts(state.window), week: amounts(state.week) } }
    : own;
}
