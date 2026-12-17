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
  outcome?: "unsent" | "unknown";
};
type Dispatch = { sent: () => void; release: () => Promise<void> };
type Meter = {
  beforeSend: (inputCeiling: number) => Promise<Dispatch>;
  finish: (usage: LanguageModelUsage) => Promise<void>;
  close: () => Promise<void>;
};

export function meter(modelId: string, reserve: Reserve): Meter {
  const price = chatModelPrice(modelId);
  if (!price) throw new Error("Unknown model price");
  let pending: Settle | undefined;
  let holding: Promise<Settle> | undefined;
  let ceiling = 0;
  let sent = false;
  let closed = false;
  async function end(): Promise<void> {
    const settle = pending;
    if (!settle) return;
    pending = undefined;
    await settle(sent ? ceiling : 0, {
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      reasoningTokens: 0,
      outcome: sent ? "unknown" : "unsent",
    });
  }
  return {
    async beforeSend(inputTokens) {
      if (pending || holding || closed) throw new Error("Unsettled model request");
      sent = false;
      ceiling = chatCostUsd(
        { inputTokens, outputTokens: outputLimit, cachedInputTokens: null, cacheWriteTokens: null },
        price,
      );
      holding = reserve(ceiling);
      pending = await holding;
      holding = undefined;
      if (typeof pending !== "function" || closed) throw new Error("Missing reservation");
      return {
        sent() {
          if (closed || !pending) throw new Error("Turn ended");
          sent = true;
        },
        release: end,
      };
    },
    async close() {
      closed = true;
      await holding?.catch(() => null);
      await end();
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
      const settle = pending;
      pending = undefined;
      await settle(chatCostUsd({ ...reported, cacheWriteTokens: null }, price), reported);
    },
  };
}
