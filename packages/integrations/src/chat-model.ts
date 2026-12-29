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

export class AssistantLimitError extends Error {
  constructor(readonly limit: "input" | "response") {
    super("Chat " + limit + " budget exceeded");
  }
}

// Legacy chat shares one budget across an answer. The assistant repeats its schemas in each stream.
const assistantInputLimit = 131_072;
// Reasoning goes back sealed, at several bytes per token, and says nothing about the question's size.
const sealedReasoning = /"encrypted_content":"([^"\\]*)"/gu;
const assistantSealedLimit = 1_048_576; // 1 MiB
function withinAssistantLimit(body: string, bytes: number): boolean {
  let sealed = 0;
  for (const [, content] of body.matchAll(sealedReasoning)) sealed += content!.length;
  return sealed <= assistantSealedLimit && bytes - sealed <= assistantInputLimit;
}
// 4 MiB per call covers 4 × 128 KiB of echoes plus 4,500 × 768 bytes for SSE deltas and framing.
const assistantResponseLimit = 4_194_304;
const MAX_RESPONSE_BYTES = 524_288; // 512 KiB
function boundedFetch(
  send: NonNullable<OpenAiFetch>,
  { measure, assistant = false }: { measure: (bytes: number) => void; assistant?: boolean },
): NonNullable<OpenAiFetch> {
  const shared = { remaining: MAX_RESPONSE_BYTES };
  return async (url, init) => {
    if (typeof init?.body !== "string") throw new Error("Expected serialized chat input");
    const bytes = Buffer.byteLength(init.body);
    if (assistant && !withinAssistantLimit(init.body, bytes))
      throw new AssistantLimitError("input");
    if (!assistant && bytes > MAX_CHAT_INPUT_TOKENS - FRAMING_TOKENS)
      throw new Error("Chat input budget exceeded");
    measure(bytes);
    const response = await send(url, init);
    if (!response.body) return response;
    const budget = assistant ? { remaining: assistantResponseLimit } : shared;
    const body = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          budget.remaining -= chunk.byteLength;
          if (assistant && budget.remaining < 0) throw new AssistantLimitError("response");
          if (!assistant && budget.remaining <= 0) throw new Error("Chat response budget exceeded");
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
export function createOfflineAssistantModel(
  modelId: string,
  options: { shareTraffic: false; fetch: NonNullable<OpenAiFetch> },
): ChatLanguageModel {
  const provider = createOpenAI({
    apiKey: "offline",
    fetch: boundedFetch(options.fetch, {
      assistant: true,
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
      { assistant: true, measure: (bytes) => requestBytes.set(model, bytes) },
    ),
  });
  const model: ChatLanguageModel = provider.responses(modelId);
  return model;
}
