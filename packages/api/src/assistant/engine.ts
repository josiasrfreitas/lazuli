import { streamText, type LanguageModel, type ModelMessage, APICallError } from "ai";
import type { AnswerPart, AnswerEvent } from "./answer.js";
import { compact, context, type History } from "./history.js";
import { instructions, type Actor } from "./prompt.js";
import { load, tools, type Conversation, type Events } from "./tools.js";
import { decode, output } from "./parts.js";
import type { Input } from "./calculation/contract.js";

type Turn = { question: string; history: History; conversation: Conversation };
function failure(error: unknown): AnswerEvent {
  if (APICallError.isInstance(error)) {
    if (error.statusCode === 429) {
      const retry = error.responseHeaders?.["retry-after"];
      const seconds =
        retry && /^\d+$/.test(retry)
          ? Number(retry)
          : Math.ceil((Date.parse(retry ?? "") - Date.now()) / 1000);
      return {
        type: "failed",
        reason: "busy",
        ...(Number.isFinite(seconds) && seconds >= 0 ? { retryAfterSeconds: seconds } : {}),
      };
    }
    if (!error.statusCode) return { type: "failed", reason: "connection" };
  }
  return { type: "failed", reason: "failed" };
}

export function createAssistant(model: LanguageModel) {
  return async function answer(
    actor: Actor,
    turn: Turn,
    events: Events,
    cancel: AbortSignal,
  ): Promise<AnswerPart[]> {
    const abort = new AbortController();
    const signal = AbortSignal.any([cancel, AbortSignal.timeout(120000), abort.signal]);
    try {
      signal.throwIfAborted();
      const { conversation, history } = turn;
      const catalog = await conversation.catalog();
      const results = await load(
        conversation,
        history.archive.flatMap((entry) => entry.ids),
      );
      const question = await conversation.mask(turn.question);
      const messages: ModelMessage[] = [
        ...history.messages,
        { role: "user", content: context(question, history.archive, results) },
      ];
      const calls = new Map<string, Input>();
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
        maxOutputTokens: 4500,
        abortSignal: signal,
        onError: () => undefined,
      };
      for (const rewrite of [false, true]) {
        const run = streamText({
          ...options,
          tools: tools(conversation, { calls, results, events, signal, abort, catalog }),
          stopWhen: ({ steps }) => rewrite || steps.length >= 11,
          prepareStep: ({ stepNumber }) => ({
            toolChoice: rewrite || stepNumber >= 10 ? "none" : "auto",
          }),
        });
        for await (const chunk of run.fullStream) {
          if (chunk.type === "error") throw chunk.error;
          if (chunk.type === "tool-error" || chunk.type === "abort") throw new Error("Interrupted");
        }
        signal.throwIfAborted();
        const steps = await run.steps;
        const last = steps.at(-1);
        if (last?.finishReason !== "stop") throw new Error("Incomplete answer");
        messages.push(...steps.flatMap((step) => step.response.messages));
        const decoded = await decode(last.text, conversation, results);
        if (decoded.unknown) {
          messages.push({
            role: "user",
            content:
              "Reescreva usando somente referências existentes nos resultados. Não invente nomes ou códigos.",
          });
          continue;
        }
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
        const archive = [
          ...history.archive,
          {
            question,
            answer: last.text,
            calls,
            ids: [...calls.keys()],
            table: answer.find((piece) => piece.type === "table")?.result,
          },
        ];
        const next = compact(messages, archive, results);
        signal.throwIfAborted();
        await events({ type: "done" });
        history.messages = next;
        history.archive = archive;
        return answer;
      }
      throw new Error("Unknown reference");
    } catch (error) {
      abort.abort(error);
      if (!cancel.aborted) await events(failure(error));
      return [];
    }
  };
}
