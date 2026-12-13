import { saoPauloDateOnly } from "@lazuli/domain";

import type { Context, StaffUser } from "../trpc/context.js";
import type { ChatDataClass } from "./access.js";
import { estimateChatCostUsd } from "./models.js";

type Db = Context["db"];

/**
 * Tool arguments as the model produced them; JSON by construction. A call refused for lack of
 * permission also records the refusal and the data class it asked for; a call that ran has neither.
 */
export type ChatToolCallRecord = {
  toolName: string;
  input: Record<string, string>;
  outcome?: "denied";
  dataClass?: ChatDataClass;
};

export type ChatUsageEntry = {
  staffUser: Pick<StaffUser, "id" | "role">;
  modelId: string;
  question: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number | null;
  reasoningTokens: number | null;
  modelRequests: number;
  toolCalls: ChatToolCallRecord[];
  durationMs: number;
  finishReason: string;
  clientDisconnected: boolean;
};

const MAX_QUESTION_LENGTH = 2000;
const MILLISECONDS_PER_DAY = 86_400_000;

export async function recordChatUsage(db: Db, entry: ChatUsageEntry): Promise<void> {
  await db.chatUsage.create({
    data: {
      staffUserId: entry.staffUser.id,
      role: entry.staffUser.role,
      modelId: entry.modelId,
      question: entry.question.slice(0, MAX_QUESTION_LENGTH),
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      cachedInputTokens: entry.cachedInputTokens,
      reasoningTokens: entry.reasoningTokens,
      modelRequests: entry.modelRequests,
      toolCalls: entry.toolCalls,
      durationMs: entry.durationMs,
      finishReason: entry.finishReason,
      clientDisconnected: entry.clientDisconnected,
    },
  });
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
  /** Sum of the per-answer estimates; answers on a model without a known price count as zero. */
  estimatedCostUsd: number;
  unpricedQuestions: number;
};

/** Usage and estimated cost per person per São Paulo day, newest day first. */
export async function chatUsageByPersonDay(
  db: Db,
  input: { days: number; now: Date },
): Promise<ChatUsageByPersonDay[]> {
  const rows = await db.chatUsage.findMany({
    where: {
      createdAt: { gte: new Date(input.now.getTime() - input.days * MILLISECONDS_PER_DAY) },
    },
    select: {
      createdAt: true,
      staffUserId: true,
      staffUser: { select: { name: true } },
      modelId: true,
      inputTokens: true,
      outputTokens: true,
      cachedInputTokens: true,
      reasoningTokens: true,
      modelRequests: true,
    },
    orderBy: { createdAt: "desc" },
  });
  const groups = new Map<string, ChatUsageByPersonDay>();
  for (const row of rows) {
    const day = saoPauloDateOnly(row.createdAt);
    const key = `${day}|${row.staffUserId}`;
    const group = groups.get(key) ?? {
      day,
      staffUserId: row.staffUserId,
      staffName: row.staffUser.name,
      questions: 0,
      modelRequests: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      estimatedCostUsd: 0,
      unpricedQuestions: 0,
    };
    const cost = estimateChatCostUsd(row.modelId, row);
    group.questions += 1;
    group.modelRequests += row.modelRequests;
    group.inputTokens += row.inputTokens;
    group.cachedInputTokens += row.cachedInputTokens ?? 0;
    group.outputTokens += row.outputTokens;
    group.reasoningTokens += row.reasoningTokens ?? 0;
    group.estimatedCostUsd += cost ?? 0;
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
  /** Sum of the estimates per model; questions on a model without a known price count as zero. */
  estimatedCostUsd: number;
  unpricedQuestions: number;
};

/**
 * Usage and estimated cost per person over every recorded question, largest cost first.
 *
 * The database sums tokens per person and model, and each sum is priced once. That equals the sum
 * of the per-answer estimates because cached tokens are a subset of the input tokens of each row.
 */
export async function chatUsageByPerson(db: Db): Promise<ChatUsageByPerson[]> {
  const sums = await db.chatUsage.groupBy({
    by: ["staffUserId", "modelId"],
    _count: { _all: true },
    _sum: { inputTokens: true, outputTokens: true, cachedInputTokens: true },
  });
  const people = await db.user.findMany({
    where: { id: { in: [...new Set(sums.map((sum) => sum.staffUserId))] } },
    select: { id: true, name: true },
  });
  const names = new Map(people.map((person) => [person.id, person.name]));
  const totals = new Map<string, ChatUsageByPerson>();
  for (const sum of sums) {
    const total = totals.get(sum.staffUserId) ?? {
      staffUserId: sum.staffUserId,
      staffName: names.get(sum.staffUserId) ?? "",
      questions: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      unpricedQuestions: 0,
    };
    const inputTokens = sum._sum.inputTokens ?? 0;
    const outputTokens = sum._sum.outputTokens ?? 0;
    const cost = estimateChatCostUsd(sum.modelId, {
      inputTokens,
      outputTokens,
      cachedInputTokens: sum._sum.cachedInputTokens,
    });
    total.questions += sum._count._all;
    total.inputTokens += inputTokens;
    total.outputTokens += outputTokens;
    total.estimatedCostUsd += cost ?? 0;
    total.unpricedQuestions += cost === null ? sum._count._all : 0;
    totals.set(sum.staffUserId, total);
  }
  return [...totals.values()].toSorted(
    (left, right) =>
      right.estimatedCostUsd - left.estimatedCostUsd ||
      left.staffName.localeCompare(right.staffName, "pt-BR"),
  );
}
