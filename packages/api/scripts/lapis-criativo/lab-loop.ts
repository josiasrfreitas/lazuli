import {
  streamText,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type ToolSet,
} from "ai";
import { z } from "zod/v4";

import type { AnswerPart } from "../../src/assistant/answer.js";
import type { Input } from "../../src/assistant/calculation/contract.js";
import { compact, context, resultIndex, type History } from "../../src/assistant/history.js";
import { outputLimit } from "../../src/assistant/meter.js";
import { sourceLabels } from "../../src/assistant/presentation.js";
import { instructions, type Actor } from "../../src/assistant/prompt.js";
import { decodeResponse } from "../../src/assistant/recover.js";
import type { Result, Results } from "../../src/assistant/result.js";
import type { Conversation, VisibleSource } from "../../src/assistant/session.js";
import { SourceError } from "../../src/assistant/sources/contract.js";
import { load, tools } from "../../src/assistant/tools.js";
import { PartError } from "../../src/assistant/visuals.js";
import { calcular, traced, type Traced } from "./lab-calculate.js";
import { guideOf, outputOf, type Level } from "./lab-levels.js";
import type { DrawnChart } from "./layers-drawn.js";
import { layeredChart } from "./layers-schema.js";
import { resolveLayers, type Adjusted } from "./layers.js";

/*
 * One question answered at one level. It is the engine's own loop with the same tools, prompt and
 * checks, written again here because the engine in use must not change: all three levels run
 * through it, so what differs between them is only what they were given.
 */
export type Answered = {
  raw: string;
  parts: (AnswerPart | DrawnChart | null)[];
  problems: string[];
  repaired: boolean;
  trace: Traced[];
};
export type Bench = {
  level: Level;
  model: LanguageModel;
  conversation: Conversation;
  actor: Actor;
  finish: (usage: LanguageModelUsage) => Promise<void>;
  /** Every call, also the failed ones; filled as they happen. */
  trace: Traced[];
  /** Whether the model reads why a calculation failed. */
  reasons: boolean;
};
type Setting = Bench & {
  catalog: readonly VisibleSource[];
  results: Results;
  calls: Map<string, Input>;
  spoken: string[];
  previous: Set<string>;
};
type Decoded = Pick<Answered, "raw" | "parts" | "problems"> & { response: ModelMessage[] };

const deadline = 120_000;
const maxSteps = 11;
const recentResults = 4;
const dayWidth = 10;
const envelope = z.strictObject({ parts: z.array(z.unknown()).max(6) });
const money = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const alias = /\b[A-Z]+(?:_[A-Z]+)*_\d+\b/gu;

/** Every alias in those texts, with the words it stands for. */
async function wordsFor(
  texts: readonly string[],
  conversation: Conversation,
): Promise<Map<string, string>> {
  const words = new Map<string, string>();
  for (const name of new Set(texts.flatMap((text) => text.match(alias) ?? [])))
    words.set(name, (await conversation.deliver(name)).text);
  return words;
}
function textsOf({ rows }: Result): string[] {
  return rows.flatMap((row) => Object.values(row).filter((value) => typeof value === "string"));
}

async function drawLayers(
  value: unknown,
  setting: Setting,
): Promise<{ part: DrawnChart | null; problems: string[]; adjusted: readonly Adjusted[] }> {
  const parsed = layeredChart.safeParse(value);
  if (!parsed.success) return { part: null, problems: ["layers: formato inválido."], adjusted: [] };
  const { conversation, catalog, results, calls, actor } = setting;
  const words = await wordsFor([JSON.stringify(value)], conversation);
  const { chart, problems, adjusted } = await resolveLayers(parsed.data, {
    load: async (id) => {
      try {
        const result = results.get(id) ?? (await conversation.result(id));
        results.set(id, result);
        for (const [name, text] of await wordsFor(textsOf(result), conversation))
          words.set(name, text);
        return result;
      } catch (error) {
        if (error instanceof SourceError) throw new PartError(`resultado ${id} inexistente.`);
        throw error;
      }
    },
    proof: (id) => {
      const call = calls.get(id);
      const [from] = Array.isArray(call?.ids) ? call.ids : [];
      return { call, source: typeof from === "string" ? results.get(from) : undefined };
    },
    messages: setting.spoken,
    labels: sourceLabels(catalog),
    reveal: (text) => text.replaceAll(alias, (name) => words.get(name) ?? name),
    today: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" })
      .format(actor.now)
      .slice(0, dayWidth),
  });
  return { part: chart, problems, adjusted };
}

function isLayers(value: unknown): boolean {
  return typeof value === "object" && value !== null && "type" in value && value.type === "layers";
}
/** The charts of layers are checked here; every other part goes through the engine's own checks. */
async function decode(raw: string, setting: Setting): Promise<Pick<Decoded, "parts" | "problems">> {
  const { parts } = envelope.parse(JSON.parse(raw));
  const { conversation, results } = setting;
  const drawn: (DrawnChart | null)[] = [];
  const problems: string[] = [];
  for (const value of parts) {
    if (!isLayers(value)) continue;
    const { part, problems: found, adjusted } = await drawLayers(value, setting);
    drawn.push(part);
    problems.push(...found, ...staleMeans(raw, adjusted));
  }
  const others = parts.filter((value) => !isLayers(value));
  if (others.length === 0) return { parts: drawn, problems };
  const rest = await decodeResponse(JSON.stringify({ parts: others }), { conversation, results });
  if (drawn.length === 0) return { parts: rest.answer, problems: rest.problems };
  const pending = [...rest.answer];
  const ordered = parts.map((value) =>
    isLayers(value) ? (drawn.shift() ?? null) : (pending.shift() ?? null),
  );
  return { parts: [...ordered, ...pending], problems: [...problems, ...rest.problems] };
}

/** The engine's reading tool as it is, and its calculation with the reason written down. */
function benchTools(
  setting: Setting,
  { signal, abort }: { signal: AbortSignal; abort: AbortController },
): ToolSet {
  const { conversation, results, calls, previous, trace, reasons, catalog } = setting;
  const state = { conversation, results, calls, previous, trace, reasons, signal, abort };
  const events = (): Promise<void> => Promise.resolve();
  const { consultar } = tools(conversation, {
    ...state,
    catalog,
    events,
  });
  if (!consultar) throw new Error("Missing tool");
  return {
    consultar: traced("consultar", { tool: consultar, state }),
    calcular: calcular(state),
  };
}

/** A mean the answer still writes with the month under way in it, against the chart beside it. */
function staleMeans(raw: string, adjusted: readonly Adjusted[]): string[] {
  return adjusted
    .filter(({ from }) => raw.includes(money.format(from)))
    .map(
      ({ from, to }) =>
        `texto: a média sem o mês em curso é ${money.format(to)}, e o gráfico usa essa. Troque ${money.format(from)} por ela e diga que o mês em curso ficou de fora.`,
    );
}

async function attempt(
  messages: ModelMessage[],
  { setting, rewrite }: { setting: Setting; rewrite: boolean },
): Promise<Decoded> {
  const { level, model, actor, catalog, finish } = setting;
  const abort = new AbortController();
  const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(deadline)]);
  let completed = 0;
  let failed: unknown = null;
  const run = streamText({
    model,
    messages,
    output: outputOf(level),
    reasoning: "low",
    providerOptions: {
      openai: {
        instructions: instructions(actor, catalog) + guideOf(level),
        store: false,
        parallelToolCalls: true,
        strictJsonSchema: true,
        promptCacheKey: `lazuli-bancada-${actor.role}-${level}`,
      },
    },
    maxRetries: 0,
    maxOutputTokens: outputLimit,
    abortSignal: signal,
    onError: ({ error }) => {
      failed = error;
    },
    tools: benchTools(setting, { signal, abort }),
    onStepEnd: async (step) => {
      completed++;
      await finish(step.usage);
    },
    stopWhen: () => rewrite || completed >= maxSteps - 1,
    prepareStep: () => ({ toolChoice: rewrite || completed >= maxSteps - 2 ? "none" : "auto" }),
  });
  await run.consumeStream();
  if (failed) throw failed;
  const steps = await run.steps;
  const last = steps.at(-1);
  if (last?.finishReason !== "stop") throw new Error("Incomplete answer");
  for (const step of steps.slice(0, -1)) messages.push(...step.response.messages);
  return {
    raw: last.text,
    response: last.response.messages,
    ...(await decode(last.text, setting)),
  };
}

/** The engine's own request for a second try, with the reasons the parts were refused. */
const AGAIN =
  "Dê a resposta completa de novo à mesma pergunta, sem mencionar a tentativa anterior, a correção, tabelas, colunas ou resultados internos. Mantenha as peças visuais pedidas. Se outra forma de gráfico for necessária, explique o motivo para a pessoa e anuncie só a forma enviada. Use apenas as colunas e referências existentes. Não invente nomes ou códigos.";
const visuals = ({ parts }: Decoded): number =>
  parts.filter((piece) => piece && (!("type" in piece) || piece.type !== "text")).length;

export async function ask(
  question: string,
  { bench, history, said }: { bench: Bench; history: History; said: string[] },
): Promise<Answered> {
  const { conversation } = bench;
  const earlier = history.archive.flatMap(({ ids }) => ids);
  const results = await load(conversation, {
    ids: earlier.slice(-recentResults),
    signal: AbortSignal.timeout(deadline),
  });
  const masked = await conversation.mask(question);
  const setting: Setting = {
    ...bench,
    catalog: await conversation.catalog(),
    results,
    calls: new Map(),
    spoken: [...said, question],
    previous: new Set(earlier),
  };
  const messages: ModelMessage[] = [
    ...history.messages,
    { role: "user", content: context(masked, { archive: history.archive, results }) },
  ];
  const first = await attempt(messages, { setting, rewrite: false });
  let chosen = first;
  if (first.problems.length > 0) {
    const request = { role: "user", content: [AGAIN, ...first.problems].join(" ") } as const;
    const second = await attempt([...messages, ...first.response, request], {
      setting,
      rewrite: true,
    });
    if (second.problems.length <= first.problems.length && visuals(second) >= visuals(first))
      chosen = second;
  }
  messages.push(...chosen.response);
  const { calls } = setting;
  const ids = [...calls.keys()];
  history.archive.push({
    question: masked,
    answer: chosen.raw,
    calls,
    ids,
    index: resultIndex(ids, results),
    table: undefined,
  });
  compact(messages, { archive: history.archive, results });
  history.messages = messages;
  said.push(question);
  return {
    raw: chosen.raw,
    parts: chosen.parts,
    problems: first.problems,
    repaired: chosen !== first,
    trace: bench.trace,
  };
}
