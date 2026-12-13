/**
 * Models the chat may use and their prices, in USD per 1M tokens (Standard tier, short context).
 *
 * Source: https://developers.openai.com/api/docs/pricing — read on 2026-12-13.
 * Cost is computed at read time from this table, so a price change only edits this file.
 */
type ChatModelPrice = { input: number; cachedInput: number; output: number };

const LUNA = "gpt-6-luna";
const TERRA = "gpt-6.1-terra";
const SOL = "gpt-6.2-sol";

export const CHAT_MODEL_IDS = [LUNA, TERRA, SOL] as const;

export type ChatModelId = (typeof CHAT_MODEL_IDS)[number];

const CHAT_MODEL_PRICES = new Map<string, ChatModelPrice>([
  [LUNA, { input: 0.1, cachedInput: 0.01, output: 0.5 }],
  [TERRA, { input: 1, cachedInput: 0.05, output: 5 }],
  [SOL, { input: 2, cachedInput: 0.1, output: 10 }],
]);

/** Cheapest tier; it chose the right tool arguments in every question of the phase 2 comparison. */
export const DEFAULT_CHAT_MODEL: ChatModelId = LUNA;

const TOKENS_PER_PRICE_UNIT = 1_000_000;

export type ChatModelOption = {
  id: ChatModelId;
  /** USD per 1M input tokens. */
  inputUsdPerMillion: number;
  /** USD per 1M output tokens. */
  outputUsdPerMillion: number;
};

/** The models the route accepts, each with the list price the interface shows beside it. */
export function chatModelOptions(): ChatModelOption[] {
  return CHAT_MODEL_IDS.flatMap((id) => {
    const price = CHAT_MODEL_PRICES.get(id);
    return price === undefined
      ? []
      : [{ id, inputUsdPerMillion: price.input, outputUsdPerMillion: price.output }];
  });
}

export function isChatModelId(value: string): value is ChatModelId {
  return CHAT_MODEL_IDS.some((modelId) => modelId === value);
}

export type ChatTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  /** Subset of `inputTokens` billed at the cached rate; null when the provider did not report it. */
  cachedInputTokens: number | null;
};

/**
 * Estimated cost in USD, or null for a model that is no longer in the price table. Reasoning
 * tokens are already part of `outputTokens` and are billed as output.
 */
export function estimateChatCostUsd(modelId: string, usage: ChatTokenUsage): number | null {
  const price = CHAT_MODEL_PRICES.get(modelId);
  if (price === undefined) return null;
  const cached = Math.min(usage.cachedInputTokens ?? 0, usage.inputTokens);
  return (
    ((usage.inputTokens - cached) * price.input +
      cached * price.cachedInput +
      usage.outputTokens * price.output) /
    TOKENS_PER_PRICE_UNIT
  );
}
