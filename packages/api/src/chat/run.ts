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

import type { Context, StaffUser } from "../trpc/context.js";
import type { ChatAccess } from "./access.js";
import { recentTurns, redactHistory } from "./history.js";
import { recordChatUsage, type ChatToolCallRecord } from "./ledger.js";
import type { ChatModelId } from "./models.js";
import {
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
  db: Context["db"];
  staffUser: StaffUser;
  messages: ChatUIMessage[];
  question: string;
  model: LanguageModel;
  modelId: ChatModelId;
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
  reasoningTokens: number | null;
  modelRequests: number;
  toolCalls: ChatToolCallRecord[];
};

/**
 * Streams one answer as a UI message stream and writes its usage row when the run ends.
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
  const totals: UsageTotals = {
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: null,
    reasoningTokens: null,
    modelRequests: 0,
    toolCalls: [],
  };
  let recorded = false;
  const record = async (finishReason: string): Promise<void> => {
    if (recorded) return;
    recorded = true;
    await writeUsage(run, {
      ...totals,
      durationMs: Math.round(performance.now() - started),
      finishReason,
    });
  };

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
    onStepEnd: (step) => {
      addStepUsage(totals, step.usage);
      for (const call of step.staticToolCalls) {
        const result = step.staticToolResults.find(
          (candidate) => candidate.toolCallId === call.toolCallId,
        );
        totals.toolCalls.push({
          toolName: call.toolName,
          input: call.input,
          ...refusalRecord(result?.output),
        });
      }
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
      // Also replaces a tool's own error text, so internal messages never reach the browser.
      onError: () => "Não foi possível gerar a resposta. Tente novamente.",
    }),
  });
}

/** The ledger fields of a refused call; empty for a call that ran or produced no result. */
function refusalRecord(
  output: ChatToolOutput | undefined,
): Pick<ChatToolCallRecord, "outcome" | "dataClass"> {
  return output !== undefined && "status" in output && output.status === "denied"
    ? { outcome: "denied", dataClass: output.dataClass }
    : {};
}

function addStepUsage(totals: UsageTotals, usage: LanguageModelUsage): void {
  totals.modelRequests += 1;
  totals.inputTokens += usage.inputTokens ?? 0;
  totals.outputTokens += usage.outputTokens ?? 0;
  totals.cachedInputTokens = sumReported(
    totals.cachedInputTokens,
    usage.inputTokenDetails.cacheReadTokens,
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

/** A failed ledger write is logged, never surfaced: the answer already reached the person. */
async function writeUsage(
  run: ChatRun,
  outcome: UsageTotals & { durationMs: number; finishReason: string },
): Promise<void> {
  try {
    await recordChatUsage(run.db, {
      staffUser: run.staffUser,
      modelId: run.modelId,
      question: run.question,
      ...outcome,
      clientDisconnected: run.clientSignal?.aborted ?? false,
    });
  } catch (error) {
    logger.error(
      { request_id: run.requestId, user_id: run.staffUser.id, ...safeError(error) },
      "Chat usage could not be recorded",
    );
  }
}
