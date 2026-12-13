import { createOpenAI } from "@ai-sdk/openai";

import { readOpenAiApiKey } from "./chat-model/env.js";

type OpenAiProvider = ReturnType<typeof createOpenAI>;
type OpenAiFetch = NonNullable<Parameters<typeof createOpenAI>[0]>["fetch"];

/** The provider-neutral language model the AI SDK consumes (`streamText({ model })`). */
export type ChatLanguageModel = ReturnType<OpenAiProvider["responses"]>;

export function isChatModelConfigured(source?: Record<string, string | undefined>): boolean {
  return readOpenAiApiKey(source) !== undefined;
}

/**
 * OpenAI Responses model for the chat, or `null` when `OPENAI_API_KEY` is absent. `fetch` exists
 * so a measurement script can observe the exact HTTP exchange; the app never passes it.
 */
export function createChatLanguageModel(
  modelId: string,
  options: { fetch?: OpenAiFetch; source?: Record<string, string | undefined> } = {},
): ChatLanguageModel | null {
  const openAiKey = readOpenAiApiKey(options.source);
  if (openAiKey === undefined) return null;
  const provider = createOpenAI({
    apiKey: openAiKey,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });
  return provider.responses(modelId);
}
