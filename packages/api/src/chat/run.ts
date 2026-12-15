import { createServiceLogger } from "@lazuli/logging";
import {
  type ModelMessage,
  createUIMessageStream,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  type LanguageModel,
  type LanguageModelUsage,
} from "ai";

import { providerOptions, serviceTier } from "./provider.js";
import { guardProvider } from "./provider-guard.js";
import { ProtectionCounts } from "./protection.js";
import type { StaffUser } from "../trpc/context.js";
import { datasetPlan, type Plan } from "./dataset.js";
import { chatCatalog, fixedItems } from "../agent-data/index.js";
import type { Block } from "../catalog/model/blocks.js";
import { createAnswer, validateAnswer } from "../catalog/model/answer.js";
import type { JsonValue } from "../catalog/definition.js";
import { ANSWER_TIMEOUT_MS, MAX_MODEL_REQUESTS, MAX_OUTPUT_TOKENS } from "./budget.js";
import { isClaude, chatModelPrice, type ChatModelId } from "./models.js";
import type { ChatStore, ChatToolCallRecord } from "./store.js";
import { chatInstructions, createChatTools, type Writer, type ChatUIMessage } from "./tools.js";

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
  access: StaffUser;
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

async function writeAnswer(run: ChatRun, writer: Writer): Promise<void> {
  const { totals, record } = recorder(run);
  const counts = new ProtectionCounts();
  try {
    const { sessionId, modelId, modelFallback } = run;
    writer.write({ type: "start", messageMetadata: { sessionId, modelId, modelFallback } });
    const client = chatCatalog(
      { staffUser: run.access, now: run.startedAt, requestId: run.requestId },
      run.store.readTool,
    );
    const answer = createAnswer(client);
    const ids: string[] = [];
    const plan = datasetPlan(run);
    const tools = createChatTools(client, {
      plan,
      ids,
      writer,
      answer,
      calls: totals.toolCalls,
      simulate: run.simulateToolFailure,
    });
    const drawing = { plan, writer, ids, answer, counts };
    const instructions = chatInstructions(run.today, { client, plan });
    const model = guardProvider(run.model, counts);
    const signal = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
    const generate = async (messages: ModelMessage[], repair: boolean): Promise<void> => {
      const result = streamText({
        model,
        messages,
        ...(tools && !repair ? { tools } : {}),
        abortSignal: signal,
        maxRetries: 0,
        ...providerOptions(run, instructions),
        stopWhen: [() => plan.selected, isStepCount(repair ? 1 : MAX_MODEL_REQUESTS - 1)],
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        onStepStart: () => markPending(totals),
        onStepEnd: async (step) => {
          counts.attempted += step.toolCalls.length;
          totals.stepPending = false;
          addStepUsage(totals, step.usage);
          counts.missingUsage = totals.unknownSteps;
          trackTier(totals, serviceTier(step.providerMetadata));
          await record("running");
        },
        onError: () => record("error"),
        onAbort: () => record("aborted"),
      });
      await consume(result.stream, drawing);
      if (plan.rejected)
        return reformulate({ ...drawing, messages, calls: totals.toolCalls }, generate);
      const columns = listedColumns(client, totals.toolCalls);
      const text = await result.text;
      const filtered = (await result.finishReason) === "content-filter";
      const rendered = displayResult(drawing, {
        text,
        filtered,
        requireBlocks: isClaude(modelId) && columns.length > 0,
      });
      if (rendered === null && !repair) {
        writer.write({ type: "data-invalid", data: true });
        await generate([...messages, ...repairMessages(await result.steps, columns)], true);
        return;
      }
      totals.text = rendered ?? "";
      await record(await result.finishReason);
    };
    await generate(run.messages, false);
    writer.write({ type: "finish" });
  } catch {
    await record("error");
    writer.write({ type: "error", errorText: STREAM_ERROR });
  } finally {
    counts.report(totals.toolCalls.filter((call) => call.outcome === "ok").length);
  }
}

function markPending(totals: UsageTotals): void {
  totals.stepPending = true;
}

async function reformulate(
  {
    plan,
    ids,
    writer,
    messages,
    calls,
  }: Drawing & { messages: ModelMessage[]; calls: ChatToolCallRecord[] },
  generate: (messages: ModelMessage[], repair: boolean) => Promise<void>,
): Promise<void> {
  const rejected = calls.at(-1);
  if (rejected) rejected.input["reformulated"] = true;
  const { issue, retryMessage } = plan.rejected!;
  // Only a completed pre-read rejection releases the claim, never a parallel call.
  delete plan.rejected;
  plan.correcting = true;
  ids.length = 0;
  await generate(
    [...messages, { role: "user", content: "Reformule fatos uma única vez. " + retryMessage }],
    false,
  );
  if (ids.length === 0)
    writer.write({ type: "data-catalog", id: "1", data: { title: "Análise", result: issue } });
}

// Only names already in the model listing. No validation feedback from private rows.
function listedColumns(
  client: ReturnType<typeof chatCatalog>,
  calls: ChatToolCallRecord[],
): string[] {
  const call = calls.find((entry) => entry.outcome === "ok");
  if (!call) return [];
  const item = fixedItems(client.list("model").items).find((entry) => entry.key === call.toolName);
  return item?.columns.map((column) => column.name) ?? [];
}
function displayResult(
  drawing: Drawing,
  result: { text: string; filtered: boolean; requireBlocks: boolean },
): string | null {
  if (result.filtered)
    return renderAnswer({ ...drawing, text: "Não foi possível responder a essa pergunta." });
  return renderAnswer({ ...drawing, text: result.text, requireBlocks: result.requireBlocks });
}

type Drawing = {
  plan: Plan;
  counts: ProtectionCounts;
  writer: Writer;
  ids: string[];
  answer: ReturnType<typeof createAnswer>;
};

async function consume(
  stream: AsyncIterable<{ type: string; text?: string }>,
  drawing: Drawing,
): Promise<void> {
  let partial = "";
  try {
    for await (const part of stream) {
      if (part.type === "text-delta") partial += part.text ?? "";
      if (part.type === "error" || part.type === "abort") throw new Error(STREAM_ERROR);
    }
  } catch {
    if (!drawing.counts.invalidUsage && partial && !/[{`[]/u.test(partial))
      renderAnswer({ ...drawing, text: partial });
    throw new Error(STREAM_ERROR);
  }
}

// Keep only the call and its reduced output. Never echo rejected JSON or a validation detail.
function repairMessages(
  steps: readonly { response: { messages: readonly ModelMessage[] } }[],
  columns: string[],
): ModelMessage[] {
  const calls = steps
    .flatMap((step) => step.response.messages)
    .filter(
      (message) =>
        message.role === "tool" ||
        (message.role === "assistant" &&
          Array.isArray(message.content) &&
          message.content.some((part) => part.type === "tool-call")),
    );
  return [
    ...calls,
    {
      role: "user",
      content: correction(columns),
    },
  ];
}

function correction(columns: string[]): string {
  if (columns.length === 0)
    return "Especificação inválida. Corrija uma vez usando os mesmos resultados.";
  const example = JSON.stringify({ blocks: [{ type: "table", result: "1", columns }] });
  return (
    'Corrija uma vez. Responda apenas JSON com um único bloco do tipo solicitado e a referência result "1". Use só os nomes de colunas do exemplo, sem valores de linhas. Se necessário, use esta tabela: ' +
    example
  );
}

function renderAnswer({
  plan,
  ids,
  writer,
  answer,
  counts,
  text,
  requireBlocks = false,
}: Drawing & { text: string; requireBlocks?: boolean }): string | null {
  if (plan.selected) return "";
  const clean = text.trim().replaceAll(/^`{3}(?:json)?\s*|\s*`{3}$/gu, "");
  if (!clean || /^[{[]/u.test(clean) || clean.includes('"blocks"')) {
    let parsed;
    try {
      // Translate only this answer's provider ID to the short local reference.
      const raw = JSON.parse(clean, (key: string, value: JsonValue): JsonValue =>
        key === "result" && value === ids[0] && ids.length === 1 ? "1" : value,
      ) as JsonValue;
      parsed = answer.validateForModel(raw);
      if (!parsed.ok) {
        counts.dropped += blockCount(raw);
        return null;
      }
      // Reject combinations the shared renderer cannot yet reproduce faithfully.
      if (
        parsed.spec.blocks.some(
          (block) =>
            block.type === "chart" &&
            (block.splitBy !== undefined ||
              block.series.some(
                (series) => series.transform !== undefined && series.transform !== "none",
              )),
        )
      ) {
        counts.dropped += parsed.spec.blocks.length;
        return null;
      }
    } catch {
      return null;
    }
    return drawLocal(parsed.spec.blocks, { answer, writer, counts });
  }
  if (requireBlocks) return null;
  writer.write({ type: "text-start", id: "answer" });
  writer.write({ type: "text-delta", id: "answer", delta: text });
  writer.write({ type: "text-end", id: "answer" });
  return text;
}

function blockCount(value: JsonValue): number {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
  return Array.isArray(value.blocks) ? value.blocks.length : 0;
}

// Keep private validation outside the retry path, including unexpected errors.
function drawLocal(
  blocks: Block[],
  { answer, writer, counts }: Omit<Drawing, "ids" | "plan">,
): string {
  const drawable = blocks.flatMap((block) => {
    const checked = validateAnswer({ blocks: [block] }, answer);
    return checked.ok ? checked.spec.blocks : [];
  });
  counts.dropped += blocks.length - drawable.length;
  if (drawable.length !== blocks.length) writer.write({ type: "data-invalid", data: true });
  if (drawable.length > 0) writer.write({ type: "data-blocks", data: { blocks: drawable } });
  return drawable.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
}

function trackTier(totals: UsageTotals, tier: string | undefined): void {
  if (tier && !totals.serviceTiers.includes(tier)) totals.serviceTiers.push(tier);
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
