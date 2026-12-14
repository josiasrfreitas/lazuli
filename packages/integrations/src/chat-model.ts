import { createOpenAI } from "@ai-sdk/openai";

import { readOpenAiApiKey } from "./chat-model/env.js";

type OpenAiProvider = ReturnType<typeof createOpenAI>;
type OpenAiFetch = NonNullable<Parameters<typeof createOpenAI>[0]>["fetch"];

/** The provider-neutral language model the AI SDK consumes (`streamText({ model })`). */
export type ChatLanguageModel = ReturnType<OpenAiProvider["responses"]>;

// Reserve one input token per UTF-8 byte, with extra capacity for provider framing.
export const MAX_CHAT_INPUT_TOKENS = 22_000;
export const FRAMING_TOKENS = 2000;

// One model instance per answer. Include SSE framing, repeated tool payloads and error bodies.
const MAX_RESPONSE_BYTES = 524_288; // 512 KiB
function boundedFetch(send: NonNullable<OpenAiFetch>): NonNullable<OpenAiFetch> {
  let remaining = MAX_RESPONSE_BYTES;
  return async (url, init) => {
    if (
      typeof init?.body !== "string" ||
      Buffer.byteLength(init.body) > MAX_CHAT_INPUT_TOKENS - FRAMING_TOKENS
    )
      throw new Error("Chat input budget exceeded");
    const response = await send(url, init);
    if (!response.body) return response;
    const body = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          remaining -= chunk.byteLength;
          if (remaining <= 0) throw new Error("Chat response budget exceeded");
          controller.enqueue(chunk);
        },
      }),
    );
    return new Response(body, response);
  };
}

export function isChatModelConfigured(
  source?: Record<string, string | undefined>,
  shared = false,
): boolean {
  return readOpenAiApiKey(source, shared) !== undefined;
}

/**
 * OpenAI Responses model for the chat, or `null` when `OPENAI_API_KEY` is absent. `fetch` exists
 * so a measurement script can observe the exact HTTP exchange; the app never passes it.
 */
export function createChatLanguageModel(
  modelId: string,
  options: {
    shareTraffic?: boolean;
    fetch?: OpenAiFetch;
    source?: Record<string, string | undefined>;
  } = {},
): ChatLanguageModel | null {
  const openAiKey = readOpenAiApiKey(options.source, options.shareTraffic);
  if (openAiKey === undefined) return null;
  const provider = createOpenAI({
    apiKey: openAiKey,
    fetch: boundedFetch(options.fetch ?? globalThis.fetch),
  });
  return provider.responses(modelId);
}
