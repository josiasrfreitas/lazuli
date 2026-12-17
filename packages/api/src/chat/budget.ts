import { MAX_CHAT_INPUT_TOKENS } from "@lazuli/integrations/chat-model";
import { chatCostUsd, type ChatModelPrice } from "./models.js";
import type { ChatLimitState } from "./limits.js";
export const MAX_MODEL_REQUESTS = 5;
export const MAX_FACT_READS = 3;
export const MAX_OUTPUT_TOKENS = 800;
export const ANSWER_TIMEOUT_MS = 120_000;
export const RESERVATION_TTL_MS = 900_000; // Fifteen minutes, well beyond the two-minute stream timeout.
export function stepEstimate(price: ChatModelPrice): number {
  return chatCostUsd(
    {
      inputTokens: MAX_CHAT_INPUT_TOKENS,
      cacheWriteTokens: MAX_CHAT_INPUT_TOKENS,
      cachedInputTokens: null,
      outputTokens: MAX_OUTPUT_TOKENS,
    },
    price,
  );
}
export function remainingReservation(price: ChatModelPrice, completed: number): number {
  return Math.max(MAX_MODEL_REQUESTS - completed, 0) * stepEstimate(price);
}
export function admissionLimit(
  state: ChatLimitState,
  maximum: number,
): (ChatLimitState & { blockedBy: "month" | "week" }) | null {
  const { month, week } = state.amounts;
  if (month.estimatedCostUsd + maximum > month.limitUsd)
    return { ...state, blockedBy: "month" as const };
  if (!state.exempt && week.estimatedCostUsd + maximum > week.limitUsd)
    return { ...state, blockedBy: "week" as const };
  return null;
}
