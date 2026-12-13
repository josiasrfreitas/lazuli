import { saoPauloMonthInstantBounds } from "@lazuli/domain";
import type { StaffUser } from "../trpc/context.js";
import { chatLimitState, saoPauloWeekBounds, type ChatLimitState } from "./limits.js";
import { activeChatPlan, type ChatSettingsValues } from "./settings.js";
import type { ChatStore } from "./store.js";

type RequestContext = { store: ChatStore; staffUser: Pick<StaffUser, "id" | "role">; now: Date };
export type ChatOwnUsage = Omit<ChatLimitState, "amounts"> & {
  plan: { key: string; label: string };
  amounts?: ChatLimitState["amounts"];
};

export async function readLimits(
  { store, staffUser, now }: RequestContext,
  settings: ChatSettingsValues,
): Promise<ChatLimitState> {
  const week = saoPauloWeekBounds(now).start;
  const month = saoPauloMonthInstantBounds(now).startInstant;
  const [people, runs] = await Promise.all([
    store.countPeople(settings, now),
    store.limitRuns(week < month ? week : month),
  ]);
  return chatLimitState({
    settings,
    people,
    now,
    runs,
    staffUserId: staffUser.id,
    exempt: staffUser.role === "SYSTEM_ADMIN",
  });
}

export async function readOwnUsage(input: RequestContext): Promise<ChatOwnUsage> {
  const settings = await input.store.readSettings();
  const { key, label } = activeChatPlan(settings);
  const { amounts, ...state } = await readLimits(input, settings);
  return { ...state, plan: { key, label }, ...(state.exempt ? { amounts } : {}) };
}
