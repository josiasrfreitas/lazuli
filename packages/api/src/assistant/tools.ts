import { jsonSchema, tool } from "ai";
import { calculate, description, schema } from "./calculation/index.js";
import { Busy } from "./calculation/busy.js";
import type { Input } from "./calculation/contract.js";
import { SourceError } from "./sources/contract.js";
import { view, type VisibleSource } from "./prompt.js";
import type { AnswerEvent, ResultRequest, ResultWindow } from "./answer.js";
import type { Result, Results } from "./result.js";

type Saved = { id: string; result: Result };
type Request = { nome: string; filtros?: Input; esquema?: boolean };
export type Conversation = {
  catalog(): Promise<readonly VisibleSource[]>;
  read(request: Request): Promise<Saved>;
  keep(result: Result, from: readonly string[]): Promise<Saved>;
  result(id: string): Promise<Result>;
  mask(text: string): Promise<string>;
  deliver(text: string): Promise<{ text: string; unknown: readonly string[] }>;
  window(request: ResultRequest): Promise<ResultWindow>;
};
export type Events = (event: AnswerEvent) => Promise<void>;
export async function load(conversation: Conversation, ids: readonly string[]): Promise<Results> {
  const results: Results = new Map();
  for (const id of ids) results.set(id, await conversation.result(id));
  return results;
}

const readSchema = {
  type: "object",
  properties: {
    nome: { type: "string" },
    filtros: { type: "object", additionalProperties: true },
    esquema: { type: "boolean" },
  },
  required: ["nome"],
  additionalProperties: false,
};
export function tools(
  conversation: Conversation,
  state: {
    events: Events;
    signal: AbortSignal;
    calls: Map<string, Input>;
    results: Results;
    abort: AbortController;
    catalog: readonly VisibleSource[];
  },
) {
  const { events, signal, calls, results, abort, catalog } = state;
  async function execute(input: Input, run: () => Promise<Saved>) {
    try {
      signal.throwIfAborted();
      const { id, result } = await run();
      signal.throwIfAborted();
      calls.set(id, input);
      results.set(id, result);
      return view(id, result);
    } catch (error) {
      if (error instanceof SourceError) return { erro: error.message };
      abort.abort(error);
      return { erro: "Não consegui concluir." };
    }
  }
  const consultar = tool({
    description: "Leia uma lista. Esquema opcional para descobrir entradas.",
    inputSchema: jsonSchema<Request>(readSchema),
    strict: false,
    execute: (request) =>
      execute(request, async () => {
        if (!catalog.some((source) => source.key === request.nome))
          throw new SourceError("Ainda não consulto esse assunto.");
        await events({ type: "reading", source: request.nome });
        return conversation.read(request);
      }),
  });
  const calcular = tool({
    description: description("ladder"),
    inputSchema: jsonSchema<Input>(schema("ladder")),
    strict: false,
    execute: (input) =>
      execute(input, async () => {
        await events({ type: "calculating" });
        const ids = [...results.keys()];
        const checked = await load(conversation, ids);
        let result: Result;
        try {
          result = await calculate(input, {
            results: checked,
            engine: "ladder",
            groups: new Map(),
            signal,
          });
        } catch (error) {
          if (signal.aborted || error instanceof Busy || !(error instanceof Error)) throw error;
          throw new SourceError(error.message);
        }
        return conversation.keep(result, input.ids as string[]);
      }),
  });
  return { consultar, calcular };
}
