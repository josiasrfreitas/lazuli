import {
  publishAnalysis,
  reviewMessage,
  needsRepair,
  publication,
  type ClaimCheck,
} from "./analysis.js";
import { alreadyShown, completeReadings, historyEvidence, type Evidence } from "./evidence.js";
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
import { chatCatalog, fixedItems, schoolDates } from "../agent-data/index.js";
import type { Block } from "../catalog/model/blocks.js";
import { createAnswer, validateAnswer } from "../catalog/model/answer.js";
import type { JsonValue } from "../catalog/definition.js";
import {
  ANSWER_TIMEOUT_MS,
  MAX_FACT_READS,
  MAX_MODEL_REQUESTS,
  MAX_OUTPUT_TOKENS,
} from "./budget.js";
import { isClaude, chatModelPrice, type ChatModelId } from "./models.js";
import type { ChatStore, ChatToolCallRecord } from "./store.js";
import {
  reviewInstructions,
  chatInstructions,
  planningInstructions,
  createChatTools,
  type Writer,
  type ChatUIMessage,
} from "./tools.js";

const STREAM_ERROR = "Não foi possível gerar a resposta. Tente novamente.";
const logger = createServiceLogger("web");

type ReasoningLevel = NonNullable<Parameters<typeof streamText>[0]["reasoning"]>;

import { prepareTurn, type Privacy } from "./masked-turn.js";
export type ChatRun = {
  privacy?: Privacy;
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
  privacy?: import("./history.js").PrivateTurn;
  memory?: Evidence[];
  droppedSentences: number;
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
  const signal = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
  const plan = datasetPlan(run);
  const { totals, record } = recorder(run, plan);
  const counts = new ProtectionCounts();
  let history = historyEvidence(run.messages);
  const readings = plan.readings!;
  try {
    writer.write({
      type: "start",
      messageMetadata: {
        sessionId: run.sessionId,
        modelId: run.modelId,
        modelFallback: run.modelFallback,
      },
    });
    if (run.privacy) {
      const prepared = await prepareTurn(run, run.privacy);
      if (!prepared.turn) {
        writeText(writer, { id: "answer", text: prepared.choice });
        await record("stop");
        writer.write({ type: "finish" });
        return;
      }
      plan.masked = prepared.turn;
      run = { ...run, messages: prepared.messages };
      history = historyEvidence(run.messages);
    }
    const dates = await run.store
      .readTool((tx) => schoolDates(tx, { access: run.access, today: run.today }))
      .catch(() => null);
    if (dates) plan.dates = dates;
    signal.throwIfAborted();
    await generateAnswer(run, { signal, writer, totals, record, plan, counts, history });

    writer.write({ type: "finish" });
  } catch {
    if (readings.length > 0) {
      totals.text = publishAnalysis({ writer, readings, history }, "");
      await record("error");
      writer.write({ type: "finish" });
    } else {
      await record("error");
      writer.write({ type: "error", errorText: STREAM_ERROR });
    }
  } finally {
    counts.report(totals.toolCalls.filter((call) => call.outcome === "ok").length);
  }
}

type Generation = ReturnType<typeof recorder> & { signal: AbortSignal } & Pick<
    Drawing,
    "writer" | "plan" | "history" | "counts"
  >;
function provider(
  run: ChatRun,
  context: Generation &
    Pick<Drawing, "ids" | "answer"> & { client: ReturnType<typeof chatCatalog> },
) {
  const { plan, writer, ids, answer, totals, record, counts, client } = context;
  const options = {
    plan,
    ids,
    writer,
    answer,
    calls: totals.toolCalls,
    simulate: run.simulateToolFailure,
  };

  const instructions = chatInstructions(run.today, { client, plan });
  const initial =
    run.messages.length === 1 ? planningInstructions(run.today, { client, plan }) : instructions;
  const model = guardProvider(run.model, counts);
  const signal = context.signal;

  // Each invocation shares the same timeout and provider guard.
  return (messages: ModelMessage[], repair: boolean) => {
    const before = plan.readings!.length;
    const final = before >= MAX_FACT_READS || totals.modelRequests >= MAX_MODEL_REQUESTS - 1;

    const tools = final || repair ? undefined : createChatTools(client, options);
    return streamText({
      model,
      messages,
      ...(tools ? { tools } : {}),
      abortSignal: signal,
      maxRetries: 0,
      ...providerOptions(
        run,
        (before ? reviewInstructions(instructions) : repair ? instructions : initial) +
          (plan.masked
            ? "\nUse apenas os pseudônimos fornecidos para pessoas. Copie o identificador completo, inclusive o sufixo. Não invente identificadores ou links."
            : ""),
      ),
      stopWhen: [() => plan.selected, isStepCount(repair || before || plan.correcting ? 1 : 2)],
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
      onError: () => (before > 0 ? undefined : record("error")),
      onAbort: () => (before > 0 ? undefined : record("aborted")),
    });
  };
}

type FinishContext = {
  run: ChatRun;
  drawing: Drawing;
  context: Generation;
  client: ReturnType<typeof chatCatalog>;
  generate: (messages: ModelMessage[], repair: boolean) => Promise<void>;
};
type Finish = (
  result: ReturnType<ReturnType<typeof provider>>,
  turn: { messages: ModelMessage[]; repair: boolean },
) => Promise<void>;
function finishers({ run, drawing, context, client, generate }: FinishContext): {
  finishReview: Finish;
  finishFixed: Finish;
} {
  const { totals, record, writer, history } = context;
  const { ids, plan, check } = drawing;
  const readings = plan.readings!;
  const review = { writer, history, readings, check };
  async function visible(result: ReturnType<ReturnType<typeof provider>>) {
    const text = await result.text;
    return plan.masked ? plan.masked.display(text, writer) : text;
  }
  async function finishReview(
    result: ReturnType<ReturnType<typeof provider>>,
    turn: { messages: ModelMessage[]; repair: boolean },
  ): Promise<void> {
    const finish = await result.finishReason;
    const text = finish === "stop" ? await visible(result) : "";
    const fixed = readings.length === 1 && readings[0]?.fixed;
    if (
      fixed &&
      finish === "stop" &&
      !text.includes('"show"') &&
      (text.startsWith("{") || isClaude(run.modelId))
    ) {
      ids[0] = fixed.callId;
      await finishFixed(result, turn);
      return;
    }
    totals.text = publishAnalysis(review, text);
    await record(finish);
  }
  async function finishFixed(
    result: ReturnType<ReturnType<typeof provider>>,
    { messages, repair }: { messages: ModelMessage[]; repair: boolean },
  ): Promise<void> {
    const columns = listedColumns(client, totals.toolCalls);
    const text = await visible(result);
    const filtered = (await result.finishReason) === "content-filter";
    const rendered = displayResult(drawing, {
      text,
      filtered,
      requireBlocks: isClaude(run.modelId) && columns.length > 0,
    });
    if (rendered === null && !repair && totals.modelRequests < MAX_MODEL_REQUESTS) {
      if (readings.length === 0) writer.write({ type: "data-invalid", data: true });
      await generate(
        [
          ...messages,
          ...(plan.masked
            ? [{ role: "user" as const, content: correction(columns) }]
            : repairMessages(await result.steps, columns)),
        ],
        true,
      );
      return;
    }
    totals.text =
      rendered ??
      (readings.length > 0
        ? publishAnalysis({ writer, readings, history }, "")
        : explainFailure(writer));
    await record(await result.finishReason);
  }
  return { finishReview, finishFixed };
}
function explainFailure(writer: Writer): string {
  const text = "Não consegui confirmar uma resposta. Pode reformular a pergunta?";
  writeText(writer, { id: "answer", text });
  return text;
}
function writeText(writer: Writer, { id, text }: { id: string; text: string }): void {
  writer.write({ type: "text-start", id });
  writer.write({ type: "text-delta", id, delta: text });
  writer.write({ type: "text-end", id });
}
function tooLarge({ writer, totals, record }: Generation): Promise<void> {
  const id = "refine";
  totals.text =
    "Há dados demais para analisar de uma vez. Escolha menos grupos ou indique um limite.";
  writeText(writer, { id, text: totals.text });
  return record("stop");
}
async function invalidClaims(
  result: ReturnType<ReturnType<typeof provider>>,
  review: Parameters<typeof needsRepair>[1],
): Promise<boolean> {
  return (await result.finishReason) === "stop" && needsRepair(await result.text, review);
}
async function generateAnswer(run: ChatRun, context: Generation): Promise<void> {
  const { plan, writer, history, counts, totals } = context;
  const readings = plan.readings!;
  const client = chatCatalog(
    { staffUser: run.access, now: run.startedAt, requestId: run.requestId },
    run.store.readTool,
  );
  const answer = createAnswer(client);
  const ids: string[] = [];

  const question = run.messages.at(-1)?.content;
  const check = { question: typeof question === "string" ? question : "", totals };
  const drawing = { plan, history, writer, ids, answer, counts, check };
  const review = { writer, history, readings, check };
  const request = provider(run, { ...context, ids, answer, client });
  const generate = async (messages: ModelMessage[], repair: boolean): Promise<void> => {
    const before = readings.length;
    const result = request(messages, repair);
    await consume(result.stream, drawing);
    if (plan.rejected)
      return reformulate({ ...drawing, messages, calls: totals.toolCalls }, generate);
    if (!completeReadings(readings)) return tooLarge(context);
    const { finishReview, finishFixed } = finishers({ run, drawing, context, client, generate });
    const canContinue = totals.modelRequests < MAX_MODEL_REQUESTS;
    if (!repair && !plan.selected && canContinue && (await invalidClaims(result, review))) {
      return generate(
        [
          ...messages,
          {
            role: "user",
            content:
              "Corrija uma vez a resposta. Remova quantidades sem fonte. Cada frase com referência deve conter apenas os tokens de células, sem palavras ao redor. Separe os comentários em outras frases. Conserve o formato solicitado.",
          },
        ],
        true,
      );
    }
    if (readings.length > 0) {
      if (readings.length > before && canContinue) {
        ids.length = 0;
        plan.selected = false;
        await generate(
          [
            ...run.messages,
            { role: "user", content: reviewMessage(readings, run.access, plan.masked) },
          ],
          false,
        );
        return;
      }
      return finishReview(result, { messages, repair });
    }
    await finishFixed(result, { messages, repair });
  };
  await generate(run.messages, false);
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
  if (ids.length === 0 && !plan.readings?.length)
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
  check: ClaimCheck;
  history: Evidence[];
  plan: Plan;
  counts: ProtectionCounts;
  writer: Writer;
  ids: string[];
  answer: ReturnType<typeof createAnswer>;
};

function canRenderPartial({ plan, counts }: Drawing): boolean {
  return !plan.masked && !plan.readings?.length && !counts.invalidUsage;
}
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
    if (canRenderPartial(drawing) && partial && !/[{`[]/u.test(partial))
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

function renderAnswer(options: Drawing & { text: string; requireBlocks?: boolean }): string | null {
  if (options.plan.selected) return options.plan.terminal ?? "";
  const clean = options.text.trim().replaceAll(/^`{3}(?:json)?\s*|\s*`{3}$/gu, "");
  if (!clean || (!clean.startsWith("{{") && /^[{[]/u.test(clean)) || clean.includes('"blocks"'))
    return renderJson(options, clean);
  if (options.requireBlocks) return null;
  const text = historyText(options.text, options);
  const { writer } = options;
  writeText(writer, { id: "answer", text });
  return text;
}
function renderJson(drawing: Drawing, clean: string): string | null {
  const { ids, counts } = drawing;
  let parsed;
  try {
    // Translate only this answer's provider ID to the short local reference.
    const raw = JSON.parse(clean, (key: string, value: JsonValue): JsonValue =>
      key === "result" && value === ids[0] && ids.length === 1 ? "1" : value,
    ) as JsonValue;
    parsed = drawing.answer.validateForModel(raw);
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
  return publishBlocks(drawing, parsed.spec.blocks);
}
function publishBlocks(drawing: Drawing, blocks: Block[]): string {
  const { writer, history, plan } = drawing;
  const reading = plan.readings?.[0];
  if (reading?.fixed) {
    const { fixed, result, evidence } = reading;
    filterHistoryText(blocks, drawing);
    if (!blocks.some((block) => block.type === "text"))
      blocks.unshift({
        type: "text",
        text: alreadyShown(evidence, history)
          ? "Esse recorte já foi apresentado."
          : "Confira os dados abaixo.",
      });
    if (alreadyShown(evidence, history))
      return drawLocal(
        blocks.filter((block) => block.type === "text"),
        drawing,
      );
    evidence.displayed = blocks.some((block) => block.type !== "text");

    writer.write({
      type: "data-catalog",
      id: "1",
      data: { title: fixed.title, input: fixed.input, result },
    });
  } else filterHistoryText(blocks, drawing);
  return drawLocal(blocks, drawing);
}
function historyText(text: string, { plan, writer, history, check }: Drawing): string {
  return (
    publication(text, { writer, history, check, readings: plan.readings ?? [] }) ||
    "Não consegui confirmar esse valor nos dados apresentados."
  );
}
function filterHistoryText(blocks: Block[], drawing: Drawing): void {
  for (const block of blocks)
    if (block.type === "text") block.text = historyText(block.text, drawing);
}
function blockCount(value: JsonValue): number {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
  return Array.isArray(value.blocks) ? value.blocks.length : 0;
}

// Keep private validation outside the retry path, including unexpected errors.
function drawLocal(
  blocks: Block[],
  { answer, writer, counts, check }: Omit<Drawing, "ids" | "plan" | "history">,
): string {
  const drawable = blocks.flatMap((block) => {
    const checked = validateAnswer({ blocks: [block] }, answer);
    return checked.ok ? checked.spec.blocks : [];
  });
  counts.dropped += blocks.length - drawable.length;
  if (drawable.length !== blocks.length) writer.write({ type: "data-invalid", data: true });
  const visible = check.sourced ? emitSourcedText(drawable, writer) : drawable;
  if (visible.length > 0) writer.write({ type: "data-blocks", data: { blocks: visible } });
  return drawable.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
}

function emitSourcedText(blocks: Block[], writer: Writer): Block[] {
  return blocks.filter((block, index) => {
    if (block.type !== "text") return true;
    const id = "source-" + index;
    writeText(writer, { id, text: block.text });
    return false;
  });
}
function trackTier(totals: UsageTotals, tier: string | undefined): void {
  if (tier && !totals.serviceTiers.includes(tier)) totals.serviceTiers.push(tier);
}
function emptyTotals(): UsageTotals {
  return {
    droppedSentences: 0,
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
      logger.error({ request_id: run.requestId }, "Chat usage could not be recorded");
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

function recorder(
  run: ChatRun,
  plan: Plan,
): {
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
      logger.error({ request_id: run.requestId }, "Chat model request failed");
    }
    if (recorded && plan.readings?.length && completeReadings(plan.readings))
      totals.memory = plan.readings.map((item) => item.evidence);
    if (plan.masked) {
      totals.privacy = plan.masked.snapshot();
      totals.text = plan.masked.history(totals.text);
      if (totals.memory)
        totals.memory = totals.memory.map(({ summary, ...rest }) =>
          summary ? { ...rest, summary: plan.masked!.history(summary) } : rest,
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
