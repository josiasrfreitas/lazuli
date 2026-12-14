import { createServiceLogger } from "@lazuli/logging";
import {
  type ModelMessage,
  createUIMessageStream,
  createUIMessageStreamResponse,
  type UIMessageStreamWriter,
  isStepCount,
  streamText,
  toUIMessageStream,
  type LanguageModel,
  type LanguageModelUsage,
} from "ai";

import type { StaffUser } from "../trpc/context.js";
import type { ChatAccess } from "./access.js";
import { ANSWER_TIMEOUT_MS, MAX_MODEL_REQUESTS, MAX_OUTPUT_TOKENS } from "./budget.js";
import { chatModelPrice, type ChatModelId } from "./models.js";
import type { ChatStore, ChatToolCallRecord } from "./store.js";
import {
  CHAT_TOOL_DATA_CLASS,
  chatInstructions,
  createChatTools,
  type ChatToolOutput,
  type ChatUIMessage,
} from "./tools.js";

const STREAM_ERROR = "Não foi possível gerar a resposta. Tente novamente.";
const logger = createServiceLogger("web");

type ReasoningLevel = NonNullable<Parameters<typeof streamText>[0]["reasoning"]>;

export type ChatRun = {
  store: ChatStore;
  staffUser: StaffUser;
  messageId: string;
  messages: ModelMessage[];
  /** The session the question was recorded in; sent to the browser with the answer. */
  sessionId: string;
  startedAt: Date;

  model: LanguageModel;
  modelId: ChatModelId;
  modelFallback: boolean;
  /** Today in `America/Sao_Paulo`, as `YYYY-MM-DD`. */
  today: string;
  simulateToolFailure: boolean;
  /** What the acting profile may read; a tool without the capability returns a typed refusal. */
  access: ChatAccess;
  /** The request's signal: only observed, so the ledger can say the client left early. */
  clientSignal?: AbortSignal | undefined;
  /** Lowest level every listed model accepts; raised only by measurement scripts. */
  reasoning?: ReasoningLevel | undefined;
  requestId?: string | undefined;
};

type UsageTotals = {
  unknownSteps: number;
  stepPending: boolean;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number | null;
  cacheWriteTokens: number | null;
  reasoningTokens: number | null;
  modelRequests: number;
  toolCalls: ChatToolCallRecord[];
  text: string;
  /** Service tiers the provider reported for the run's requests. */
  serviceTiers: string[];
};

/**
 * Streams one answer as a UI message stream and writes its usage row after each completed step.
 *
 * The run is consumed on the server independently of the response body, so a client that
 * disconnects mid-stream does not abort the model call: the answer finishes, the provider reports
 * the real usage, and the row is still written (with `clientDisconnected`).
 */

export function streamChatAnswer(run: ChatRun): Response {
  return createUIMessageStreamResponse({
    stream: createUIMessageStream<ChatUIMessage>({
      execute: ({ writer }) => writeAnswer(run, writer),
      onError: () => STREAM_ERROR,
    }),
  });
}

async function writeAnswer(
  run: ChatRun,
  writer: UIMessageStreamWriter<ChatUIMessage>,
): Promise<void> {
  const { totals, record } = recorder(run);
  try {
    const tools = createChatTools({
      readTool: run.store.readTool,
      today: run.today,
      access: run.access,
      simulateToolFailure: run.simulateToolFailure,
    });

    const result = streamText({
      model: run.model,
      instructions: chatInstructions(run.today),
      messages: run.messages,
      tools,
      timeout: ANSWER_TIMEOUT_MS,
      maxRetries: 0,
      providerOptions: { openai: { store: false, parallelToolCalls: false } },
      stopWhen: isStepCount(MAX_MODEL_REQUESTS),
      reasoning: run.reasoning ?? "low",
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      onStepStart: () => {
        totals.stepPending = true;
      },
      onStepEnd: async (step) => {
        totals.stepPending = false;
        addStepUsage(totals, step.usage);
        totals.text += step.text;
        const tier = step.providerMetadata?.["openai"]?.["serviceTier"];
        if (typeof tier === "string" && !totals.serviceTiers.includes(tier))
          totals.serviceTiers.push(tier);
        for (const call of step.staticToolCalls) {
          const result = step.staticToolResults.find(
            (candidate) => candidate.toolCallId === call.toolCallId,
          );
          totals.toolCalls.push({
            toolName: call.toolName,
            input: call.input,
            dataClass: CHAT_TOOL_DATA_CLASS[call.toolName],
            outcome: callOutcome(result === undefined ? undefined : { output: result.output }),
          });
        }
        await record("running");
      },
      onEnd: ({ finishReason }) => record(finishReason),
      onError: () => record("error"),
      onAbort: () => record("aborted"),
    });

    // Read independently of client backpressure. A rejected read bypasses the SDK's
    // error chunks and can carry the complete provider request.
    const reader = toUIMessageStream<typeof tools, ChatUIMessage>({
      stream: result.stream,
      tools,
      sendReasoning: false,
      messageMetadata: ({ part }) =>
        part.type === "start"
          ? { sessionId: run.sessionId, modelId: run.modelId, modelFallback: run.modelFallback }
          : undefined,
      // Also replaces a tool's own error text, so internal messages never reach the browser.
      onError: () => STREAM_ERROR,
    }).getReader();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      writer.write(chunk.value);
    }
  } catch {
    await record("error");
    writer.write({ type: "error", errorText: STREAM_ERROR });
  }
}

/** How a call ended: no result means the tool threw; a typed refusal means it was denied. */
function callOutcome(
  result: { output: ChatToolOutput } | undefined,
): ChatToolCallRecord["outcome"] {
  if (result === undefined) return "error";
  const { output } = result;
  return "status" in output && output.status === "denied" ? "denied" : "ok";
}

function emptyTotals(): UsageTotals {
  return {
    unknownSteps: 0,
    stepPending: false,
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: null,
    cacheWriteTokens: null,
    reasoningTokens: null,
    modelRequests: 0,
    toolCalls: [],
    text: "",
    serviceTiers: [],
  };
}

function addStepUsage(totals: UsageTotals, usage: LanguageModelUsage): void {
  totals.modelRequests += 1;
  if (usage.inputTokens === undefined || usage.outputTokens === undefined) {
    totals.unknownSteps += 1;
    return;
  }
  totals.inputTokens += usage.inputTokens;
  totals.outputTokens += usage.outputTokens;
  totals.cachedInputTokens = sumReported(
    totals.cachedInputTokens,
    usage.inputTokenDetails.cacheReadTokens,
  );
  totals.cacheWriteTokens = sumReported(
    totals.cacheWriteTokens,
    usage.inputTokenDetails.cacheWriteTokens,
  );
  totals.reasoningTokens = sumReported(
    totals.reasoningTokens,
    usage.outputTokenDetails.reasoningTokens,
  );
}

/** Keeps null while the provider has not reported the detail in any step. */
function sumReported(total: number | null, value: number | undefined): number | null {
  return value === undefined ? total : (total ?? 0) + value;
}

/** Retry the same cumulative snapshot once. Duplicate writes cannot add tokens. */
async function writeUsage(
  run: ChatRun,
  outcome: UsageTotals & { messageId: string; durationMs: number; finishReason: string },
): Promise<void> {
  const disconnected = run.clientSignal?.aborted ?? false;
  const status = runStatus(outcome.finishReason, disconnected);
  const attempts = 2;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await run.store.recordRun({
        status,
        startedAt: run.startedAt,
        staffUserId: run.staffUser.id,
        sessionId: run.sessionId,
        modelId: run.modelId,
        ...outcome,
        serviceTier: outcome.serviceTiers.length === 0 ? null : outcome.serviceTiers.join(","),
        clientDisconnected: disconnected,
        prices: chatModelPrice(run.modelId),
      });
      return;
    } catch {
      logger.error(
        { request_id: run.requestId, user_id: run.staffUser.id },
        "Chat usage could not be recorded",
      );
    }
  }
}
function runStatus(
  reason: string,
  disconnected: boolean,
): "running" | "finished" | "failed" | "disconnected" {
  if (reason === "running") return "running";
  if (reason === "error" || reason === "aborted") return "failed";
  return disconnected ? "disconnected" : "finished";
}

function recorder(run: ChatRun): {
  totals: UsageTotals;
  record: (reason: string) => Promise<void>;
} {
  const started = performance.now();
  const totals = emptyTotals();
  const messageId = run.messageId;
  let recorded = false;
  const record = async (finishReason: string): Promise<void> => {
    if (recorded) return;
    recorded = finishReason !== "running";
    if ((finishReason === "error" || finishReason === "aborted") && totals.stepPending) {
      totals.modelRequests += 1;
      totals.unknownSteps += 1;
      logger.error(
        { request_id: run.requestId, user_id: run.staffUser.id },
        "Chat model request failed",
      );
    }
    await writeUsage(run, {
      messageId,
      ...totals,
      durationMs: Math.round(performance.now() - started),
      finishReason,
    });
  };

  return { totals, record };
}
