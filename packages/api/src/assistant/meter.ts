import type { LanguageModelUsage } from "ai";
import { chatCostUsd, chatModelPrice } from "../chat/models.js";
export const outputLimit = 4500;
export type Settle = (cost: number, usage: Usage) => Promise<void>;
export type Reserve = (ceiling: number) => Promise<Settle>;
export type Usage = {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
};
type Meter = {
  beforeSend: (inputCeiling: number) => Promise<void>;
  finish: (usage: LanguageModelUsage) => Promise<void>;
};

export function meter(modelId: string, reserve: Reserve): Meter {
  const price = chatModelPrice(modelId);
  if (!price) throw new Error("Unknown model price");
  let pending: Settle | undefined;
  return {
    async beforeSend(inputTokens) {
      if (pending) throw new Error("Unsettled model request");
      pending = await reserve(
        chatCostUsd(
          {
            inputTokens,
            outputTokens: outputLimit,
            cachedInputTokens: null,
            cacheWriteTokens: null,
          },
          price,
        ),
      );
      if (typeof pending !== "function") throw new Error("Missing reservation");
    },
    async finish(usage) {
      if (!pending) throw new Error("Unexpected usage");
      const { inputTokens, outputTokens } = usage;
      if (inputTokens === undefined || outputTokens === undefined)
        throw new Error("Incomplete usage");
      const reported = {
        inputTokens,
        outputTokens,
        cachedInputTokens: usage.inputTokenDetails.cacheReadTokens ?? 0,
        reasoningTokens: usage.outputTokenDetails.reasoningTokens ?? 0,
      };
      await pending(chatCostUsd({ ...reported, cacheWriteTokens: null }, price), reported);
      pending = undefined;
    },
  };
}
