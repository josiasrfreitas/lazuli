/**
 * Models the chat may use and their prices, in USD per 1M tokens (Standard tier, short context).
 *
 * Source: https://developers.openai.com/api/docs/pricing — read on 2026-12-13.
 * Each usage row copies the prices in force when it ran, so a change here prices new runs only.
 */
export type ChatModelPrice = { input: number; cachedInput: number; output: number };

const LUNA = "gpt-6-luna";
const TERRA = "gpt-6.1-terra";
const SOL = "gpt-6.2-sol";

const SONNET = "claude-sonnet-5-5";
export const HAIKU = "claude-haiku-5-5";
const OPUS = "claude-opus-5-5";
export const CLAUDE_IDS = [SONNET, HAIKU, OPUS] as const;
export function isClaude(id: string): boolean {
  return id.startsWith("claude-");
}
export const CHAT_MODEL_IDS = [LUNA, TERRA, SOL, ...CLAUDE_IDS] as const;

export type ChatModelId = (typeof CHAT_MODEL_IDS)[number];

const CHAT_MODEL_PRICES = new Map<string, ChatModelPrice>([
  [LUNA, { input: 0.1, cachedInput: 0.01, output: 0.5 }],
  [TERRA, { input: 1, cachedInput: 0.05, output: 5 }],
  [SOL, { input: 2, cachedInput: 0.1, output: 10 }],
  // https://platform.claude.com/docs/en/about-claude/pricing (2026-12-14).
  // Five-minute writes cost 1.25x input ($2.50, $0.125, $5). The input cap keeps Haiku below 100k.
  [SONNET, { input: 2, cachedInput: 0.1, output: 10 }],
  [HAIKU, { input: 0.1, cachedInput: 0.01, output: 0.5 }],
  [OPUS, { input: 4, cachedInput: 0.2, output: 20 }],
]);

/**
 * The provider's complimentary daily tokens for shared traffic are counted per group of models,
 * in input plus output tokens, resetting at 00:00 UTC; a request that would take the day past the
 * group's figure is billed in full. `none` means the model is not eligible and always charged.
 *
 * Source: https://help.openai.com/en/articles/10306912-sharing-feedback-evaluation-and-fine-tuning-data-and-api-inputs-and-outputs-with-openai
 * — read on 2026-12-13. Of the listed models, `gpt-6-sol`, `gpt-6.1-sol` and `gpt-6-astra` are
 * also in the larger group and `gpt-5.6-terra` and `gpt-5.6-luna` in the smaller one.
 */
export type ChatAllowanceGroup = "larger" | "smaller" | "none";

const CHAT_MODEL_ALLOWANCE = new Map<string, ChatAllowanceGroup>([
  [LUNA, "larger"],
  [TERRA, "none"],
  [SOL, "none"],
]);

/** The complimentary-token group of a model; a model outside the table is taken as charged. */
export function chatAllowanceGroup(modelId: string): ChatAllowanceGroup {
  return CHAT_MODEL_ALLOWANCE.get(modelId) ?? "none";
}

/** Cheapest tier; it chose the right tool arguments in every question of the phase 2 comparison. */
export const DEFAULT_CHAT_MODEL: ChatModelId = LUNA;

// Legacy unpriced runs predate Claude. Preserve their OpenAI maximum.
export function maximumChatCostUsd(usage: ChatTokenUsage): number {
  return Math.max(...[LUNA, TERRA, SOL].map((id) => estimateChatCostUsd(id, usage) ?? 0));
}
const CACHE_WRITE_PRICE_MULTIPLIER = 1.25;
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

/** Refuse corrupt accounting data rather than quietly crediting it to the school. */
export function checkedCost(value: number): number {
  if (!Number.isFinite(value) || value < 0) throw new RangeError("Invalid chat cost");
  return value;
}

export function checkCounters(values: readonly (number | null)[]): void {
  for (const value of values) {
    if (value !== null && (!Number.isSafeInteger(value) || value < 0))
      throw new RangeError("Invalid chat counter");
  }
}

export type ChatTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  /** Subset of `inputTokens` billed at the cached rate; null when the provider did not report it. */
  cachedInputTokens: number | null;
  /** Cache writes are included in the total input and distinct from reads. */
  cacheWriteTokens: number | null;
};

/** The price in force now, or null for a model outside the table. */
export function chatModelPrice(modelId: string): ChatModelPrice | null {
  return CHAT_MODEL_PRICES.get(modelId) ?? null;
}

/** Estimated cost in USD of the current table's price, or null for a model outside it. */
export function estimateChatCostUsd(modelId: string, usage: ChatTokenUsage): number | null {
  const price = chatModelPrice(modelId);
  return price === null ? null : chatCostUsd(usage, price);
}

/**
 * Cost in USD at the given unit prices. Reasoning tokens are already part of `outputTokens` and are
 * billed as output; cached tokens are a subset of the input billed at the cached rate.
 */
export function chatCostUsd(usage: ChatTokenUsage, price: ChatModelPrice): number {
  checkCounters([
    usage.inputTokens,
    usage.outputTokens,
    usage.cachedInputTokens,
    usage.cacheWriteTokens,
  ]);
  for (const rate of [price.input, price.cachedInput, price.output]) checkedCost(rate);
  const cached = usage.cachedInputTokens ?? 0;
  const uncached = usage.inputTokens - cached;
  const writes = usage.cacheWriteTokens ?? 0;
  if (writes > uncached) throw new RangeError("Invalid chat cache totals");
  return checkedCost(
    ((uncached - writes) * price.input +
      writes * price.input * CACHE_WRITE_PRICE_MULTIPLIER +
      cached * price.cachedInput +
      usage.outputTokens * price.output) /
      TOKENS_PER_PRICE_UNIT,
  );
}

// Measured questions averaged 93% input and 7% output. Use uncached input for comparison.
const MULTIPLIER_DIGITS = 3;
const MEASURED_MIX = {
  inputTokens: 93,
  outputTokens: 7,
  cachedInputTokens: null,
  cacheWriteTokens: null,
};
type RelativeOption = { id: ChatModelId; multiplier: number };
function mixCost(id: ChatModelId): number {
  const amount = estimateChatCostUsd(id, MEASURED_MIX);
  if (!amount) throw new Error("Missing model price");
  return amount;
}
export function offeredOptions(
  settings: {
    offeredModelIds: ChatModelId[];
    defaultModelId: ChatModelId;
    unavailable?: ChatModelId[];
  },
  admin: boolean,
): ((ChatModelOption | RelativeOption) & { unavailable?: boolean })[] {
  const base = mixCost(settings.defaultModelId);
  return chatModelOptions()
    .filter((model) => settings.offeredModelIds.includes(model.id))
    .map((model) =>
      admin
        ? model
        : {
            id: model.id,
            multiplier: Number((mixCost(model.id) / base).toPrecision(MULTIPLIER_DIGITS)),
          },
    )
    .map((model) =>
      settings.unavailable?.includes(model.id) ? { ...model, unavailable: true } : model,
    );
}
