import { anthropicModel } from "./chat-model/anthropic.js";
import { createOpenAI } from "@ai-sdk/openai";

export { haikuEnabled } from "./chat-model/env.js";
import { readAnthropicApiKey, readOpenAiApiKey } from "./chat-model/env.js";

type OpenAiProvider = ReturnType<typeof createOpenAI>;
type OpenAiFetch = NonNullable<Parameters<typeof createOpenAI>[0]>["fetch"];

/** The provider-neutral language model the AI SDK consumes (`streamText({ model })`). */
export type ChatLanguageModel = ReturnType<OpenAiProvider["responses"]>;

// Reserve one input token per UTF-8 byte, with extra capacity for provider framing.
export const MAX_CHAT_INPUT_TOKENS = 22_000;
const FRAMING_TOKENS = 2000;

// The SDK request metadata can omit fields added during HTTP serialization. The chat creates
// a fresh model per answer and streams one step at a time. Retain only the current byte count.
const requestBytes = new WeakMap<object, number>();

export function chatInputCeiling(model: object): number {
  const bytes = requestBytes.get(model);
  return bytes === undefined ? MAX_CHAT_INPUT_TOKENS : bytes + FRAMING_TOKENS;
}

// One model instance per answer. Include SSE framing, repeated tool payloads and error bodies.
const MAX_RESPONSE_BYTES = 524_288; // 512 KiB
function boundedFetch(
  send: NonNullable<OpenAiFetch>,
  {
    measure,
    limit = MAX_CHAT_INPUT_TOKENS - FRAMING_TOKENS,
  }: { measure: (bytes: number) => void; limit?: number },
): NonNullable<OpenAiFetch> {
  let remaining = MAX_RESPONSE_BYTES;
  return async (url, init) => {
    if (typeof init?.body !== "string") throw new Error("Expected serialized chat input");
    const bytes = Buffer.byteLength(init.body);
    if (bytes > limit) throw new Error("Chat input budget exceeded");
    measure(bytes);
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
 * A fresh model per answer, or `null` when its provider key is absent. `fetch` exists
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
  if (modelId.startsWith("claude-")) {
    const key = readAnthropicApiKey(options.source);
    if (!key) return null;
    const claude = anthropicModel(modelId, {
      apiKey: key,
      send: boundedFetch(options.fetch ?? globalThis.fetch, {
        measure: (bytes) => requestBytes.set(claude, bytes),
      }),
    });
    return claude;
  }
  const openAiKey = readOpenAiApiKey(options.source, options.shareTraffic);
  if (openAiKey === undefined) return null;
  const provider = createOpenAI({
    apiKey: openAiKey,
    fetch: boundedFetch(options.fetch ?? globalThis.fetch, {
      measure: (bytes) => {
        requestBytes.set(model, bytes);
      },
    }),
  });
  const model: ChatLanguageModel = provider.responses(modelId);
  return model;
}

export function hasAnthropicKey(source?: Record<string, string | undefined>): boolean {
  return readAnthropicApiKey(source) !== undefined;
}

// The lab replays full multi-step exchanges. Keep the legacy chat budget unchanged.
// A transport is mandatory and no environment key is read, even on a configured host.
const assistantInputLimit = 131_072;
export function createOfflineAssistantModel(
  modelId: string,
  options: { shareTraffic: false; fetch: NonNullable<OpenAiFetch> },
): ChatLanguageModel {
  const provider = createOpenAI({
    apiKey: "offline",
    fetch: boundedFetch(options.fetch, {
      limit: assistantInputLimit,
      measure: (bytes) => requestBytes.set(model, bytes),
    }),
  });
  const model: ChatLanguageModel = provider.responses(modelId);
  return model;
}

// The reservation covers the actual serialized bytes plus provider framing.
// Leaving either the key or reservation out cannot fall back to a shared key.
export function createReservedAssistantModel(
  modelId: string,
  options: {
    shareTraffic: false;
    beforeSend: (
      inputCeiling: number,
    ) => Promise<{ sent: () => void; release: () => Promise<void> }>;
    source?: Record<string, string | undefined>;
  },
): ChatLanguageModel {
  const apiKey = readOpenAiApiKey(options.source, options.shareTraffic);
  if (!apiKey || options.shareTraffic !== false) throw new Error("Private assistant unavailable");
  const provider = createOpenAI({
    apiKey,
    fetch: boundedFetch(
      async (url, init) => {
        const dispatch = await options.beforeSend(chatInputCeiling(model));
        if (init?.signal?.aborted) {
          await dispatch.release();
          init.signal.throwIfAborted();
        }
        dispatch.sent();
        return globalThis.fetch(url, init);
      },
      { limit: assistantInputLimit, measure: (bytes) => requestBytes.set(model, bytes) },
    ),
  });
  const model: ChatLanguageModel = provider.responses(modelId);
  return model;
}
