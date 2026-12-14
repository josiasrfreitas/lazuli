import type { Context } from "../trpc/context.js";
import { storedCostUsd } from "./ledger.js";
import { chatAllowanceGroup, isClaude, maximumChatCostUsd } from "./models.js";
import type { ChatSettingsValues } from "./settings.js";

type Db = Context["db"];

export type ChatAllowanceGroupMeter = {
  group: "larger" | "smaller";
  usedTokens: number;
  dailyTokens: number;
  /** What today's tokens of the group would cost at their stored prices: the allowance's value. */
  usedCostUsd: number;
  /** True from the first run that took the day's total past the figure: it is billed in full. */
  over: boolean;
  /** Estimated cost of the runs from that one on, at their stored prices. */
  excessCostUsd: number;
};

export type ChatDailyAllowance = {
  /** The UTC day counted, as `YYYY-MM-DD`: the provider's allowance resets at 00:00 UTC. */
  utcDay: string;
  groups: ChatAllowanceGroupMeter[];
  /** Models outside any group are always charged. */
  charged: { usedTokens: number; estimatedCostUsd: number };
  /** Tokens per service tier the provider reported, for comparison with the arithmetic above. */
  serviceTiers: { tier: string; tokens: number }[];
};

type Run = {
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number | null;
  cacheWriteTokens: number | null;
  inputUsdPerMillion: { toString: () => string } | null;
  cachedInputUsdPerMillion: { toString: () => string } | null;
  outputUsdPerMillion: { toString: () => string } | null;
  serviceTier: string | null;
};

const UTC_DAY_LENGTH = 10;
const MILLISECONDS_PER_DAY = 86_400_000;

function groupMeter(
  runs: Run[],
  figure: { group: "larger" | "smaller"; dailyTokens: number },
): ChatAllowanceGroupMeter {
  const { group, dailyTokens } = figure;
  let usedTokens = 0;
  let usedCostUsd = 0;
  let excessCostUsd = 0;
  for (const run of runs) {
    usedTokens += run.inputTokens + run.outputTokens;
    const cost = storedCostUsd(run) ?? maximumChatCostUsd(run);
    usedCostUsd += cost;
    if (usedTokens > dailyTokens) excessCostUsd += cost;
  }
  return {
    group,
    usedTokens,
    dailyTokens,
    usedCostUsd,
    over: usedTokens > dailyTokens,
    excessCostUsd,
  };
}

/**
 * The school's tokens today against the provider's complimentary daily allowance, per model
 * group. Informational for the SYSTEM_ADMIN: it never blocks anyone nor changes the model.
 */
export function dailyAllowance(input: {
  runs: Run[];
  settings: Pick<
    ChatSettingsValues,
    "complimentaryLargerDailyTokens" | "complimentarySmallerDailyTokens"
  >;
  now: Date;
}): ChatDailyAllowance {
  const { settings } = input;
  const runs = input.runs.filter((run) => !isClaude(run.modelId));
  const inGroup = (group: string): Run[] =>
    runs.filter((run) => chatAllowanceGroup(run.modelId) === group);
  const charged = inGroup("none");
  const tiers = new Map<string, number>();
  for (const run of runs)
    if (run.serviceTier !== null)
      tiers.set(
        run.serviceTier,
        (tiers.get(run.serviceTier) ?? 0) + run.inputTokens + run.outputTokens,
      );
  return {
    utcDay: input.now.toISOString().slice(0, UTC_DAY_LENGTH),
    groups: [
      groupMeter(inGroup("larger"), {
        group: "larger",
        dailyTokens: settings.complimentaryLargerDailyTokens,
      }),
      groupMeter(inGroup("smaller"), {
        group: "smaller",
        dailyTokens: settings.complimentarySmallerDailyTokens,
      }),
    ],
    charged: {
      usedTokens: charged.reduce((total, run) => total + run.inputTokens + run.outputTokens, 0),
      estimatedCostUsd: charged.reduce(
        (total, run) => total + (storedCostUsd(run) ?? maximumChatCostUsd(run)),
        0,
      ),
    },
    serviceTiers: [...tiers].map(([tier, tokens]) => ({ tier, tokens })),
  };
}

/** Today's runs of everyone since 00:00 UTC, in the order they were recorded. */
export async function readDailyAllowance(
  db: Db,
  input: { settings: ChatSettingsValues; now: Date },
): Promise<ChatDailyAllowance> {
  const dayStart = new Date(`${input.now.toISOString().slice(0, UTC_DAY_LENGTH)}T00:00:00Z`);
  const runs = await db.chatUsage.findMany({
    where: {
      sharedTraffic: true,
      deletedAt: null,
      createdAt: { gte: dayStart, lt: new Date(dayStart.getTime() + MILLISECONDS_PER_DAY) },
    },
    orderBy: { createdAt: "asc" },
    select: {
      uncertainUsd: true,
      modelId: true,
      inputTokens: true,
      outputTokens: true,
      cachedInputTokens: true,
      cacheWriteTokens: true,
      inputUsdPerMillion: true,
      cachedInputUsdPerMillion: true,
      outputUsdPerMillion: true,
      serviceTier: true,
    },
  });
  return dailyAllowance({ runs, settings: input.settings, now: input.now });
}
