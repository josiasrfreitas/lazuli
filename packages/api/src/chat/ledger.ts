import { saoPauloDateOnly } from "@lazuli/domain";

import type { Context, StaffUser } from "../trpc/context.js";
import { estimateChatCostUsd } from "./models.js";

type Db = Context["db"];

/** Tool arguments as the model produced them; JSON by construction. */
export type ChatToolCallRecord = { toolName: string; input: Record<string, string> };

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
