import type { ToolDetail } from "./answer.js";
import { failureDetails, type FailureDetails } from "./diagnostics.js";
import { AssistantError } from "./failure.js";
import { EngineError } from "./engine-error.js";
import { newRecord, note, type AnswerRecord } from "./record.js";
import { outputLimit } from "./meter.js";
import {
  streamText,
  type LanguageModelUsage,
  type LanguageModel,
  type ModelMessage,
  APICallError,
} from "ai";
import type { AnswerPart, AnswerEvent } from "./answer.js";
import {
  previousChoices,
  retainAccepted,
  resultIndex,
  compact,
  context,
  type History,
} from "./history.js";
import { instructions, type Actor } from "./prompt.js";
import { load, tools, type Events } from "./tools.js";
import { decode, output } from "./parts.js";
import type { Input } from "./calculation/contract.js";
import type { Conversation, VisibleSource } from "./session.js";
import type { Results } from "./result.js";
import type { Decoded } from "./parts.js";

type OpenTurn = {
  question: string;
  history: History;
  conversation: Conversation;
  /** Terms of this question the person lets through from now on. */
  release?: readonly string[];
};
type Turn = Omit<OpenTurn, "conversation"> & {
  conversation: Conversation | ((signal: AbortSignal) => Promise<Conversation>);
};
const rateLimited = 429,
  milliseconds = 1000,
  deadline = 120_000,
  recentResults = 4,
  maxSteps = 11,
  initialSteps = maxSteps - 1;
function failure(error: Error | null): AnswerEvent {
  if (error instanceof AssistantError) return { type: "failed", reason: error.reason };
  if (error instanceof TypeError && /fetch failed|terminated|network error/iu.test(error.message))
    return { type: "failed", reason: "connection" };
  if (APICallError.isInstance(error)) {
    if (error.statusCode === rateLimited) {
      return busy(error.responseHeaders?.["retry-after"]);
    }
    if (!error.statusCode) return { type: "failed", reason: "connection" };
  }
  return { type: "failed", reason: "failed" };
}

type Report = {
  failure?: (details: FailureDetails) => void;
  close?: () => Promise<void>;
  finish?: (usage: LanguageModelUsage) => Promise<void>;
  call?: (name: string, input: object) => void;
  /** Filled while the answer is made, so that it also tells how far a failed one went. */
  record?: AnswerRecord;
  /** Given only for the developer's account: the whole of each call, for its details. */
  details?: ToolDetail[];
};
type Run = {
  record: AnswerRecord;
  timing: { step: number; startedAt: number };
  report: Report;
  model: LanguageModel;
  actor: Actor;
  conversation: Conversation;
  catalog: readonly VisibleSource[];
  results: Results;
  previous: Set<string>;
  calls: Map<string, Input>;
  signal: AbortSignal;
  abort: AbortController;
  events: Events;
};
function repairRequest(decoded: Decoded): ModelMessage {
  return {
    role: "user",
    content: [
      "Dê a resposta completa de novo à mesma pergunta, sem mencionar a tentativa anterior, a correção, tabelas, colunas ou resultados internos. Mantenha as peças visuais pedidas. Se outra forma de gráfico for necessária, explique o motivo para a pessoa e anuncie só a forma enviada. Use apenas as colunas e referências existentes. Não invente nomes ou códigos.",
      ...(decoded.alternative
        ? [
            "Explique em uma frase simples por que os dados não permitem a apresentação pedida e mostre ou ofereça uma alternativa adequada.",
          ]
        : []),
      ...decoded.problems,
    ].join(" "),
  };
}
async function consume(stream: ReturnType<typeof streamText>["fullStream"]): Promise<void> {
  for await (const chunk of stream) {
    if (chunk.type === "error") throw chunk.error;
    if (chunk.type === "tool-error" || chunk.type === "abort") throw new EngineError("interrupted");
  }
}
type Candidate = { decoded: Decoded; response: ModelMessage[] };
async function attempt(
  messages: ModelMessage[],
  { state: runState, rewrite }: { state: Run; rewrite: boolean },
): Promise<Candidate> {
  const { model, actor, conversation, catalog, results, calls, signal, abort, events } = runState;
  const options = {
    model,
    messages,
    output,
    reasoning: "low" as const,
    providerOptions: {
      openai: {
        instructions: instructions(actor, catalog),
        store: false,
        parallelToolCalls: true,
        strictJsonSchema: true,
        promptCacheKey: "lazuli-bancada-" + actor.role + "-ladder",
      },
    },
    maxRetries: 0,
    maxOutputTokens: outputLimit,
    abortSignal: signal,
    onError: () => null,
  };
  let completed = 0;
  const run = streamText({
    ...options,
    tools: tools(conversation, {
      calls,
      results,
      events,
      signal,
      abort,
      catalog,
      previous: runState.previous,
      record: (call) => note(() => runState.record.tools.push(call)),
      detail: runState.report.details && ((call) => runState.report.details?.push(call)),
    }),
    onStepEnd: async (step) => {
      completed++;
      for (const call of step.toolCalls) {
        if (call.input && typeof call.input === "object")
          runState.report.call?.(call.toolName, call.input as object);
      }
      await runState.report.finish?.(step.usage);
    },
    stopWhen: () => rewrite || completed >= initialSteps,
    prepareStep: () => {
      runState.timing.step++;
      note(() => runState.record.steps++);
      runState.timing.startedAt = performance.now();
      return { toolChoice: rewrite || completed >= initialSteps - 1 ? "none" : "auto" };
    },
  });
  await consume(run.fullStream);
  signal.throwIfAborted();
  const steps = await run.steps;
  const last = steps.at(-1);
  if (last?.finishReason !== "stop") throw new EngineError("incomplete_answer");
  messages.push(...steps.slice(0, -1).flatMap((step) => step.response.messages));
  const number = rewrite ? 2 : 1;
  const decoded = await decode(last.text, {
    conversation,
    results,
    tell: (piece) => runState.record.pieces.push({ attempt: number, ...piece }),
  });
  return { decoded, response: last.response.messages };
}

function worse(first: Decoded, next: Decoded): boolean {
  if (first.alternative)
    return (
      !next.answer.some((piece) => piece?.type === "text" && piece.text.trim()) ||
      next.problems.length > 0
    );
  const requested = first.answer.filter((piece) => piece?.type !== "text").length;
  const delivered = next.answer.filter((piece) => piece && piece.type !== "text").length;
  return delivered < requested || next.problems.length > first.problems.length;
}

function needsRepair(decoded: Decoded): boolean {
  return decoded.unknown || decoded.problems.length > 0;
}

async function repair(
  messages: ModelMessage[],
  { first, state }: { first: Candidate; state: Run },
): Promise<Candidate> {
  note(() => {
    state.record.repair = first.decoded.unknown ? "unknown_alias" : "refused_piece";
  });
  const retry = [...messages, ...first.response, repairRequest(first.decoded)];
  try {
    const second = await attempt(retry, { state, rewrite: true });
    if (second.decoded.unknown) throw new EngineError("unknown_reference");
    if (first.decoded.unknown || !worse(first.decoded, second.decoded)) return second;
  } catch (error) {
    state.signal.throwIfAborted();
    if (first.decoded.unknown || error instanceof AssistantError) throw error;
    state.report.failure?.(failureDetails(error instanceof Error ? error : null, state.timing));
  }
  return first;
}
async function generate(messages: ModelMessage[], state: Run): Promise<Decoded> {
  const first = await attempt(messages, { state, rewrite: false });
  const chosen = needsRepair(first.decoded) ? await repair(messages, { first, state }) : first;
  state.signal.throwIfAborted();
  messages.push(...chosen.response);
  note(() => {
    state.record.delivered = chosen === first ? 1 : 2;
    state.record.fallback = chosen.decoded.alternative ?? false;
  });
  return chosen.decoded;
}
export async function emit(
  decoded: Decoded,
  { signal, events }: Pick<Run, "signal" | "events">,
): Promise<AnswerPart[]> {
  const answer: AnswerPart[] = [];
  for (const [position, piece] of decoded.answer.entries()) {
    signal.throwIfAborted();
    if (!piece) {
      await events({ type: "omitted", position });
      continue;
    }
    answer.push(piece);
    await events(
      piece.type === "text"
        ? { type: "text", position, delta: piece.text }
        : { type: "part", position, part: piece },
    );
  }

  return answer;
}
type Arguments = [actor: Actor, turn: Turn, events: Events, cancel: AbortSignal];
type Answer = (...args: Arguments) => Promise<AnswerPart[]>;
async function prepare(
  { conversation, history, question: raw, release = [], events }: OpenTurn & { events: Events },
  signal: AbortSignal,
): Promise<{
  catalog: readonly VisibleSource[];
  results: Results;
  question: string;
  messages: ModelMessage[];
}> {
  const catalog = await conversation.catalog();
  signal.throwIfAborted();
  const ids = history.archive.flatMap((entry) => entry.ids);
  const first = history.archive.find((entry) => entry.table)?.table;
  const recent = ids.slice(-recentResults);
  if (first && !recent.includes(first)) recent.unshift(first);
  const results = await load(conversation, { ids: recent, signal });
  signal.throwIfAborted();
  const { text: question, hidden } = await conversation.protect(raw, {
    offered: previousChoices(history),
    release,
  });
  if (hidden.length > 0) await events({ type: "hidden", terms: hidden });
  return {
    catalog,
    results,
    question,
    messages: [
      ...history.messages,
      { role: "user", content: context(question, { archive: history.archive, results }) },
    ],
  };
}
async function complete(
  state: Run,
  { messages, question, history }: { messages: ModelMessage[]; question: string; history: History },
): Promise<AnswerPart[]> {
  const { conversation, events, calls, results, signal } = state;
  const decoded = await generate(messages, state);

  const archive = [
    ...history.archive,
    {
      question,
      answer: decoded.masked,
      calls,
      ids: [...calls.keys()],
      index: resultIndex([...calls.keys()], results),
      table: decoded.answer.find((piece) => piece?.type === "table")?.result,
    },
  ];
  if (decoded.alternative || decoded.answer.includes(null))
    retainAccepted(messages, decoded.masked);
  compact(messages, { archive, results });
  signal.throwIfAborted();
  conversation.checkHistory?.({ messages, archive });
  const answer = await emit(decoded, state);
  await events({ type: "done" });
  history.messages = messages;
  history.archive = archive;

  return answer;
}
export function createAssistant(model: LanguageModel, report: Report = {}): Answer {
  return async function answer(...[actor, turn, events, cancel]: Arguments): Promise<AnswerPart[]> {
    const abort = new AbortController();
    const signal = AbortSignal.any([cancel, AbortSignal.timeout(deadline), abort.signal]);
    const calls = new Map<string, Input>();
    let conversation: Conversation | undefined;
    const timing = { step: 0, startedAt: performance.now() };
    try {
      signal.throwIfAborted();

      conversation =
        typeof turn.conversation === "function"
          ? await turn.conversation(signal)
          : turn.conversation;
      const { catalog, results, question, messages } = await prepare(
        { ...turn, conversation, events },
        signal,
      );
      const state = {
        record: report.record ?? newRecord(),
        timing,
        report,
        model,
        actor,
        conversation,
        previous: new Set(turn.history.archive.flatMap((item) => item.ids)),
        catalog,
        results,
        calls,
        signal,
        abort,
        events,
      };
      return await complete(state, { messages, question, history: turn.history });
    } catch (error) {
      abort.abort(error);
      await conversation?.discard([...calls.keys()]);
      if (!cancel.aborted) {
        const cause = error instanceof Error ? error : null;
        report.failure?.(failureDetails(cause, timing));
        await events(failure(cause));
      }
      return [];
    } finally {
      await report.close?.();
    }
  };
}

function busy(retry: string | undefined): AnswerEvent {
  const seconds =
    retry && /^\d+$/.test(retry)
      ? Number(retry)
      : Math.ceil((Date.parse(retry ?? "") - Date.now()) / milliseconds);
  return {
    type: "failed",
    reason: "busy",
    ...(Number.isFinite(seconds) && seconds >= 0 ? { retryAfterSeconds: seconds } : {}),
  };
}
