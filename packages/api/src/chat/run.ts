import { randomUUID } from "node:crypto";
import { createServiceLogger, safeError } from "@lazuli/logging";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type LanguageModel,
  type LanguageModelUsage,
} from "ai";

import type { StaffUser } from "../trpc/context.js";
import type { ChatAccess } from "./access.js";
import { recentTurns, redactHistory } from "./history.js";
import { chatModelPrice, type ChatModelId } from "./models.js";
import type { ChatStore, ChatToolCallRecord } from "./store.js";
import {
  CHAT_TOOL_DATA_CLASS,
  chatInstructions,
  createChatTools,
  type ChatToolOutput,
  type ChatUIMessage,
} from "./tools.js";

const logger = createServiceLogger("web");

/** A tool-using answer takes two model requests; the limit stops a model that keeps calling. */
const MAX_MODEL_REQUESTS = 4;
const MAX_OUTPUT_TOKENS = 800;

type ReasoningLevel = NonNullable<Parameters<typeof streamText>[0]["reasoning"]>;

export type ChatRun = {
  store: ChatStore;
  staffUser: StaffUser;
  messages: ChatUIMessage[];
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
export async function streamChatAnswer(run: ChatRun): Promise<Response> {
  const tools = createChatTools({
    today: run.today,
    access: run.access,
    simulateToolFailure: run.simulateToolFailure,
  });
  const started = performance.now();
  const totals = emptyTotals();
  const messageId = randomUUID();
  let recorded = false;
  const record = async (finishReason: string): Promise<void> => {
    if (recorded) return;
    recorded = finishReason !== "running";
    await writeUsage(run, {
      messageId,
      ...totals,
      durationMs: Math.round(performance.now() - started),
      finishReason,
    });
  };

  await record("running");
  const result = streamText({
    model: run.model,
    instructions: chatInstructions(run.today),
    // The same tools go to the conversion: it re-applies `toModelOutput` to tool results that
    // the client sends back in the history, so rows never reach the model on later turns either.
    // Before that, the history is cut to the latest turns and cleared of what the acting profile
    // may not see: it comes from the browser, which may hold a session from a broader profile.
    messages: await convertToModelMessages(redactHistory(recentTurns(run.messages), run.access), {
      tools,
      ignoreIncompleteToolCalls: true,
    }),
    tools,
    stopWhen: isStepCount(MAX_MODEL_REQUESTS),
    reasoning: run.reasoning ?? "low",
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    onStepEnd: async (step) => {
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
    onError: async ({ error }) => {
      logger.error(
        { request_id: run.requestId, user_id: run.staffUser.id, ...safeError(error) },
        "Chat model request failed",
      );
      await record("error");
    },
    onAbort: () => record("aborted"),
  });

  // No await: removes the response's backpressure so the run completes without a reader.
  void result.consumeStream();

  return createUIMessageStreamResponse({
    stream: toUIMessageStream<typeof tools, ChatUIMessage>({
      stream: result.stream,
      tools,
      sendReasoning: false,
      messageMetadata: ({ part }) =>
        part.type === "start"
          ? { sessionId: run.sessionId, modelId: run.modelId, modelFallback: run.modelFallback }
          : undefined,
      // Also replaces a tool's own error text, so internal messages never reach the browser.
      onError: () => "Não foi possível gerar a resposta. Tente novamente.",
    }),
  });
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
  totals.inputTokens += usage.inputTokens ?? 0;
  totals.outputTokens += usage.outputTokens ?? 0;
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
    } catch (error) {
      logger.error(
        { request_id: run.requestId, user_id: run.staffUser.id, ...safeError(error) },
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
