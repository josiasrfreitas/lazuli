import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

type MockOptions = NonNullable<ConstructorParameters<typeof MockLanguageModelV4>[0]>;
type StreamResult = Extract<MockOptions["doStream"], object[]>[number];
type StreamPart = StreamResult["stream"] extends ReadableStream<infer Part> ? Part : never;

export const SLOW_CHUNK_DELAY_MS = 20;

export type StepUsage = { input: number; cached?: number; output: number; reasoning?: number };

/** The fields these tests read from a UI message stream chunk (`data: {...}` in the SSE body). */
export type UiChunk = {
  type: string;
  delta?: string;
  errorText?: string;
  output?: {
    months: { month: string; enrollments: number }[];
    total: number;
    rows: { studentName: string }[];
    /** Present on the result of a tool that reads a restricted data class. */
    status?: string;
    dataClass?: string;
  };
};

function finish(usage: StepUsage, reason: "stop" | "tool-calls"): StreamPart {
  return {
    type: "finish",
    finishReason: { unified: reason, raw: undefined },
    usage: {
      inputTokens: {
        total: usage.input,
        noCache: usage.input - (usage.cached ?? 0),
        cacheRead: usage.cached,
        cacheWrite: undefined,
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

function periodToolCallStep(
  toolName: "enrollmentsByMonth" | "revenueByMonth",
  call: { period: Period; usage: StepUsage },
): StreamResult {
  return step(
    [
      {
        type: "tool-call",
        toolCallId: "call-1",
        toolName,
        input: JSON.stringify(call.period),
      },
      finish(call.usage, "tool-calls"),
    ],
    null,
  );
}

/** A model request that answers with one call to the enrollments tool. */
export function toolCallStep(period: Period, usage: StepUsage): StreamResult {
  return periodToolCallStep("enrollmentsByMonth", { period, usage });
}

/** A model request that answers with one call to the revenue tool. */
export function revenueCallStep(period: Period, usage: StepUsage): StreamResult {
  return periodToolCallStep("revenueByMonth", { period, usage });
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
  return new Request("http://lazuli.test/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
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
