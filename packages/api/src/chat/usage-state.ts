import { saoPauloMonthInstantBounds } from "@lazuli/domain";
import type { StaffUser } from "../trpc/context.js";
import { chatLimitState, saoPauloWeekBounds, type ChatLimitState } from "./limits.js";
import { type ChatSettingsValues } from "./settings.js";
import { isClaude } from "./models.js";
import type { ChatStore } from "./store.js";

type RequestContext = {
  store: Pick<ChatStore, "countPeople" | "limitRuns" | "readSettings">;
  staffUser: Pick<StaffUser, "id" | "role">;
  now: Date;
  modelId?: string;
};

export async function readLimits(
  { store, staffUser, now, modelId }: RequestContext,
  settings: ChatSettingsValues,
): Promise<ChatLimitState> {
  const week = saoPauloWeekBounds(now).start;
  const month = saoPauloMonthInstantBounds(now).startInstant;
  const [people, runs] = await Promise.all([
    store.countPeople(settings, now),
    store.limitRuns(week < month ? week : month, now),
  ]);
  const anthropic = isClaude(modelId ?? settings.defaultModelId);
  return chatLimitState({
    settings: anthropic
      ? { ...settings, monthlyPoolUsd: 100, overrideMonth: null, overridePoolUsd: null }
      : settings,
    people,
    now,
    runs: runs.filter((run) => isClaude(run.modelId ?? "") === anthropic),
    staffUserId: staffUser.id,
    exempt: staffUser.role === "SYSTEM_ADMIN",
  });
}

export async function readAvailableLimits(
  input: RequestContext,
  settings: ChatSettingsValues,
): Promise<ChatLimitState> {
  const primary = await readLimits(input, settings);
  const alternate = settings.offeredModelIds.find(
    (id) => isClaude(id) !== isClaude(settings.defaultModelId),
  );
  if (!primary.blockedBy || !alternate) return primary;
  const other = await readLimits({ ...input, modelId: alternate }, settings);
  return other.blockedBy ? primary : other;
}

export async function readOwnUsage(
  input: RequestContext & { settings?: ChatSettingsValues; configured?: boolean },
): Promise<ChatOwnUsage> {
  const settings = input.settings ?? (await input.store.readSettings());

  const { week, month, blockedBy } = await readAvailableLimits(input, settings);
  const available = input.configured !== false && blockedBy === null;
  if (input.staffUser.role !== "SYSTEM_ADMIN")
    return { available, week, blockedBy: week.reached ? "week" : null };
  return {
    available,
    week,
    blockedBy,
    monthResetsAt: blockedBy === "month" ? month.resetsAt : null,
  };
}
export type ChatOwnUsage = Pick<ChatLimitState, "blockedBy" | "week"> & {
  available: boolean;
  monthResetsAt?: string | null;
};
