import { saoPauloMonthInstantBounds } from "@lazuli/domain";
import type { StaffUser } from "../trpc/context.js";
import { chatLimitState, saoPauloWeekBounds, type ChatLimitState } from "./limits.js";
import { type ChatSettingsValues } from "./settings.js";
import { isClaude, type ChatModelId } from "./models.js";
import type { ChatStore } from "./store.js";

type RequestContext = {
  store: Pick<ChatStore, "countPeople" | "limitRuns" | "readSettings">;
  staffUser: Pick<StaffUser, "id" | "role">;
  now: Date;
  modelId?: string;
};

type Pools = { openai: ChatLimitState; anthropic: ChatLimitState };
export async function readPools(
  { store, staffUser, now }: RequestContext,
  settings: ChatSettingsValues,
): Promise<Pools> {
  const week = saoPauloWeekBounds(now).start;
  const month = saoPauloMonthInstantBounds(now).startInstant;
  const [people, runs] = await Promise.all([
    store.countPeople(settings, now),
    store.limitRuns(week < month ? week : month, now),
  ]);
  const pool = (anthropic: boolean): ChatLimitState =>
    chatLimitState({
      settings: anthropic
        ? { ...settings, monthlyPoolUsd: 100, overrideMonth: null, overridePoolUsd: null }
        : settings,
      people,
      now,
      runs: runs.filter((run) => isClaude(run.modelId ?? "") === anthropic),
      staffUserId: staffUser.id,
      exempt: staffUser.role === "SYSTEM_ADMIN",
    });
  return { openai: pool(false), anthropic: pool(true) };
}

function forModel(pools: Pools, id: string): ChatLimitState {
  return isClaude(id) ? pools.anthropic : pools.openai;
}
export async function readLimits(
  input: RequestContext,
  settings: ChatSettingsValues,
): Promise<ChatLimitState> {
  const pools = await readPools(input, settings);
  return forModel(pools, input.modelId ?? settings.defaultModelId);
}

export function pickerState(
  pools: Pools,
  settings: ChatSettingsValues,
): { defaultModelId: ChatModelId; unavailable: ChatModelId[]; limits: ChatLimitState } {
  const unavailable = settings.offeredModelIds.filter(
    (id) => forModel(pools, id).blockedBy !== null,
  );
  const primary = settings.defaultModelId;
  const defaultModelId = unavailable.includes(primary)
    ? (settings.offeredModelIds.find((id) => !unavailable.includes(id)) ?? primary)
    : primary;
  return { defaultModelId, unavailable, limits: forModel(pools, defaultModelId) };
}

export async function readOwnUsage(
  input: RequestContext & { settings?: ChatSettingsValues; configured?: boolean },
): Promise<ChatOwnUsage> {
  const settings = input.settings ?? (await input.store.readSettings());

  const pools = await readPools(input, settings);
  const { week, month, blockedBy } = pickerState(pools, settings).limits;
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
