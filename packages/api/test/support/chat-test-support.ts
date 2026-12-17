import type { TransactionClient } from "@lazuli/db";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

import type { CostedChatRun } from "../../src/chat/limits.js";
import { DEFAULT_CHAT_SETTINGS, type ChatSettingsValues } from "../../src/chat/settings.js";
import type { ChatRunRecord, ChatStore, ChatTurnStart } from "../../src/chat/store.js";
import { createChatResponder, type ChatDependencies } from "../../src/chat/transport.js";

type MockOptions = NonNullable<ConstructorParameters<typeof MockLanguageModelV4>[0]>;
export type StreamResult = Extract<MockOptions["doStream"], object[]>[number];
export type StreamPart = StreamResult["stream"] extends ReadableStream<infer Part> ? Part : never;

export const SLOW_CHUNK_DELAY_MS = 20;

export type StepUsage = {
  input: number;
  cached?: number;
  written?: number;
  output: number;
  reasoning?: number;
};

/** The fields these tests read from a UI message stream chunk (`data: {...}` in the SSE body). */
export type UiChunk = {
  type: string;
  delta?: string;
  errorText?: string;
  messageMetadata?: { sessionId?: string };
  data?: { result?: { status: string; dataClass?: string } };
};

function finish(usage: StepUsage, reason: "stop" | "tool-calls"): StreamPart {
  return {
    type: "finish",
    finishReason: { unified: reason, raw: undefined },
    usage: {
      inputTokens: {
        total: usage.input,
        noCache: usage.input - (usage.cached ?? 0) - (usage.written ?? 0),
        cacheRead: usage.cached,
        cacheWrite: usage.written,
      },
      outputTokens: {
        total: usage.output,
        text: usage.output - (usage.reasoning ?? 0),
        reasoning: usage.reasoning,
      },
    },
  };
}

function step(chunks: StreamPart[], chunkDelayInMs: number | null): StreamResult {
  return { stream: simulateReadableStream({ chunks, chunkDelayInMs, initialDelayInMs: null }) };
}

type Period = { startMonth: string; endMonth: string };

/** Replay simultaneous calls even when the API requested parallel calls off. */
export function hostileCalls(inputs: object[], prefix = "attack"): StreamResult {
  const parts = inputs.map((input, index): StreamPart => ({
    type: "tool-call",
    toolCallId: prefix + index,
    toolName: "consultar",
    input: JSON.stringify({ pedido: input }),
  }));
  return step([...parts, finish({ input: 22_000, output: 800 }, "tool-calls")], null);
}

function periodToolCallStep(key: string, call: { period: Period; usage: StepUsage }): StreamResult {
  return step(
    [
      {
        type: "tool-call",
        toolCallId: "call-1",
        toolName: "consultar",
        input: JSON.stringify({
          pedido: {
            key,
            input: { period: { from: call.period.startMonth, to: call.period.endMonth } },
          },
        }),
      },
      finish(call.usage, "tool-calls"),
    ],
    null,
  );
}

/** Ask the single catalog tool for a period of monthly revenue. */
export function toolCallStep(period: Period, usage: StepUsage): StreamResult {
  return periodToolCallStep("receita_mensal", { period, usage });
}

function textChunks(text: string, usage: StepUsage): StreamPart[] {
  const words = text.split(" ").map((word, index) => (index === 0 ? word : ` ${word}`));
  return [
    { type: "text-start", id: "text-1" },
    ...words.map((delta): StreamPart => ({ type: "text-delta", id: "text-1", delta })),
    { type: "text-end", id: "text-1" },
    finish(usage, "stop"),
  ];
}

/** A model request that answers with text, one word per chunk. */
export function textStep(text: string, usage: StepUsage): StreamResult {
  return step(textChunks(text, usage), null);
}

/** The same answer with a pause between chunks, so a test can leave while it is streaming. */
export function slowTextStep(text: string, usage: StepUsage): StreamResult {
  return step(textChunks(text, usage), SLOW_CHUNK_DELAY_MS);
}

/** A fake model that replays one scripted stream per model request and records each prompt. */
export function scriptedChatModel(steps: StreamResult[]): MockLanguageModelV4 {
  return new MockLanguageModelV4({ doStream: steps });
}

export function userMessage(text: string, id = "user-1"): object {
  return { id, role: "user", parts: [{ type: "text", text }] };
}

export function chatRequest(body: object, signal?: AbortSignal): Request {
  const { modelId, viewAs, simulateToolFailure, ...payload } = body as {
    modelId?: string;
    viewAs?: string;
    simulateToolFailure?: boolean;
  };
  return new Request("http://lazuli.test/api/chat", {
    method: "POST",
    headers: {
      ...(modelId ? { "x-chat-model": modelId } : {}),
      ...(viewAs ? { "x-chat-view-as": viewAs } : {}),
      ...(simulateToolFailure ? { "x-chat-failure": "true" } : {}),
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
    ...(signal === undefined ? {} : { signal }),
  });
}

/** Reads the whole response and returns the UI message chunks the browser would receive. */
export async function readUiChunks(response: Response): Promise<UiChunk[]> {
  const body = await response.text();
  return body
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice("data: ".length)) as UiChunk);
}

/** An in-memory chat store for unit tests: no database, records what the responder wrote. */
export type MemoryChatStore = ChatStore & {
  settings: ChatSettingsValues;
  runs: CostedChatRun[];
  turns: ChatTurnStart[];
  records: ChatRunRecord[];
  /** Session ids owned by someone else, which `startTurn` refuses. */
  foreignSessions: Set<string>;
};

export const MEMORY_SESSION_ID = "00000000-0000-0000-0000-00000000c4a7";

export function memoryChatStore(overrides: Partial<ChatSettingsValues> = {}): MemoryChatStore {
  const store: MemoryChatStore = {
    readTool: (read) => Promise.resolve(read({} as TransactionClient)),
    settings: { ...DEFAULT_CHAT_SETTINGS, ...overrides },
    runs: [],
    turns: [],
    records: [],
    foreignSessions: new Set(),
    readSettings: () => Promise.resolve(store.settings),
    countPeople: () => Promise.resolve(1),
    limitRuns: () => Promise.resolve(store.runs),
    startTurn: (turn) => {
      store.turns.push(turn);
      if (turn.sessionId !== undefined && store.foreignSessions.has(turn.sessionId))
        return Promise.resolve(null);
      return Promise.resolve({
        messageId: "test",
        history: [],
        sessionId: turn.sessionId ?? MEMORY_SESSION_ID,
      });
    },
    recordRun: (run) => {
      if (run.status !== "running") store.records.push(run);
      return Promise.resolve();
    },
  };
  return store;
}

/** The responder with an in-memory store, as the unit tests build it. */
export function memoryResponder(
  dependencies: Omit<ChatDependencies, "createStore" | "isConfigured"> & {
    isConfigured?: () => boolean;
  },
  store: ChatStore = memoryChatStore(),
): ReturnType<typeof createChatResponder> {
  return createChatResponder({
    isConfigured: () => true,
    ...dependencies,
    createStore: () => store,
  });
}

export function datasetStep(
  input: object,
  { key = "recebiveis", ...usage }: StepUsage & { key?: "fatos" | "recebiveis" },
): StreamResult {
  return step(
    [
      { type: "text-start", id: "draft" },
      { type: "text-delta", id: "draft", delta: "R$ 987654321" },
      { type: "text-end", id: "draft" },
      {
        type: "tool-call",
        toolCallId: "call-1",
        toolName: "consultar",
        input: JSON.stringify({ pedido: { key, input } }),
      },
      finish(usage, "tool-calls"),
    ],
    null,
  );
}

export function composeStep(input: object, usage: StepUsage): StreamResult {
  return step(
    [
      {
        type: "tool-call",
        toolCallId: "compose-call",
        toolName: "compor",
        input: JSON.stringify(input),
      },
      finish(usage, "tool-calls"),
    ],
    null,
  );
}
