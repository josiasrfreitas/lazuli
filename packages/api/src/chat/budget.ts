import { MAX_CHAT_INPUT_TOKENS } from "@lazuli/integrations/chat-model";
import { chatCostUsd, type ChatModelPrice } from "./models.js";
import type { ChatLimitState } from "./limits.js";
export const MAX_MODEL_REQUESTS = 4;
export const MAX_OUTPUT_TOKENS = 800;
export function remainingReservation(price: ChatModelPrice, completed: number): number {
  const maximum = chatCostUsd(
    {
      inputTokens: MAX_CHAT_INPUT_TOKENS,
      cacheWriteTokens: MAX_CHAT_INPUT_TOKENS,
      cachedInputTokens: null,
      outputTokens: MAX_OUTPUT_TOKENS,
    },
    price,
  );
  return Math.max(MAX_MODEL_REQUESTS - completed, 0) * maximum;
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
