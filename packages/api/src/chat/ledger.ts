import { saoPauloDateOnly } from "@lazuli/domain";

import type { Context } from "../trpc/context.js";
import { checkedCost, chatCostUsd, maximumChatCostUsd } from "./models.js";
import { storedPrices } from "./store.js";

type Db = Context["db"];

const MILLISECONDS_PER_DAY = 86_400_000;

const USAGE_SELECT = {
  createdAt: true,
  staffUserId: true,
  uncertainUsd: true,
  modelId: true,
  inputTokens: true,
  outputTokens: true,
  cachedInputTokens: true,
  cacheWriteTokens: true,
  reasoningTokens: true,
  modelRequests: true,
  inputUsdPerMillion: true,
  cachedInputUsdPerMillion: true,
  outputUsdPerMillion: true,
} as const;

/** A run's cost at the prices it stored; null when it stored none ("no estimate"). */
export function storedCostUsd(
  row: Parameters<typeof storedPrices>[0] & {
    uncertainUsd?: { toString: () => string } | null;
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens: number | null;
    cacheWriteTokens: number | null;
  },
): number | null {
  const prices = storedPrices(row);
  return prices === null
    ? null
    : chatCostUsd(row, prices) + checkedCost(Number(row.uncertainUsd ?? 0));
}

export type ChatUsageByPersonDay = {
  /** Civil day in `America/Sao_Paulo`, as `YYYY-MM-DD`. */
  day: string;
  staffUserId: string;
  staffName: string;
  questions: number;
  modelRequests: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  /** Sum of the per-answer estimates at their stored prices; unpriced answers use the highest configured price. */
  estimatedCostUsd: number;
  unpricedQuestions: number;
};

async function staffNames(db: Db, ids: string[]): Promise<Map<string, string>> {
  const people = await db.user.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, name: true },
  });
  return new Map(people.map((person) => [person.id, person.name]));
}

/** Usage and estimated cost per person per São Paulo day, newest day first. */
export async function chatUsageByPersonDay(
  db: Db,
  input: { days: number; now: Date },
): Promise<ChatUsageByPersonDay[]> {
  const rows = await db.chatUsage.findMany({
    where: {
      deletedAt: null,
      createdAt: { gte: new Date(input.now.getTime() - input.days * MILLISECONDS_PER_DAY) },
    },
    select: USAGE_SELECT,
    orderBy: { createdAt: "desc" },
  });
  const names = await staffNames(
    db,
    rows.map((row) => row.staffUserId),
  );
  const groups = new Map<string, ChatUsageByPersonDay>();
  for (const row of rows) {
    const day = saoPauloDateOnly(row.createdAt);
    const key = `${day}|${row.staffUserId}`;
    const group = groups.get(key) ?? {
      day,
      staffUserId: row.staffUserId,
      staffName: names.get(row.staffUserId) ?? "",
      questions: 0,
      modelRequests: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      estimatedCostUsd: 0,
      unpricedQuestions: 0,
    };
    const cost = storedCostUsd(row);
    group.questions += 1;
    group.modelRequests += row.modelRequests;
    group.inputTokens += row.inputTokens;
    group.cachedInputTokens += row.cachedInputTokens ?? 0;
    group.outputTokens += row.outputTokens;
    group.reasoningTokens += row.reasoningTokens ?? 0;
    group.estimatedCostUsd += cost ?? maximumChatCostUsd(row);
    group.unpricedQuestions += cost === null ? 1 : 0;
    groups.set(key, group);
  }
  return [...groups.values()].toSorted(
    (left, right) =>
      right.day.localeCompare(left.day) || left.staffName.localeCompare(right.staffName, "pt-BR"),
  );
}

export type ChatUsageByPerson = {
  staffUserId: string;
  staffName: string;
  questions: number;
  inputTokens: number;
  outputTokens: number;
  /** Sum of the per-answer estimates at their stored prices; unpriced answers use the highest configured price. */
  estimatedCostUsd: number;
  unpricedQuestions: number;
};

/** Usage and estimated cost per person over every recorded question, largest cost first. */
export async function chatUsageByPerson(db: Db): Promise<ChatUsageByPerson[]> {
  const rows = await db.chatUsage.findMany({ where: { deletedAt: null }, select: USAGE_SELECT });
  const names = await staffNames(
    db,
    rows.map((row) => row.staffUserId),
  );
  const totals = new Map<string, ChatUsageByPerson>();
  for (const row of rows) {
    const total = totals.get(row.staffUserId) ?? {
      staffUserId: row.staffUserId,
      staffName: names.get(row.staffUserId) ?? "",
      questions: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      unpricedQuestions: 0,
    };
    const cost = storedCostUsd(row);
    total.questions += 1;
    total.inputTokens += row.inputTokens;
    total.outputTokens += row.outputTokens;
    total.estimatedCostUsd += cost ?? maximumChatCostUsd(row);
    total.unpricedQuestions += cost === null ? 1 : 0;
    totals.set(row.staffUserId, total);
  }
  return [...totals.values()].toSorted(
    (left, right) =>
      right.estimatedCostUsd - left.estimatedCostUsd ||
      left.staffName.localeCompare(right.staffName, "pt-BR"),
  );
}
