import type { ChatProvider } from "@lazuli/api";

/** Product names, the same in every language. */
export const providerNames = {
  openai: "OpenAI",
  anthropic: "Anthropic",
} as const satisfies Record<ChatProvider, string>;

export function modelProvider(modelId: string): ChatProvider {
  return modelId.startsWith("claude-") ? "anthropic" : "openai";
}

export function byProvider<Value>(
  { openai, anthropic }: Record<ChatProvider, Value>,
  provider: ChatProvider,
): Value {
  return provider === "openai" ? openai : anthropic;
}
