import { AmbiguousColumn } from "./calculation/ambiguous-column.js";
import { jsonSchema, tool, type Schema, type ToolSet } from "ai";
import { calculate, description, schema } from "./calculation/index.js";
import { UnusedResults } from "./calculation/unused-results.js";
import { Busy } from "./calculation/busy.js";
import type { Input } from "./calculation/contract.js";
import { SourceError } from "./sources/contract.js";
import { sourceLabels } from "./presentation.js";
import { view } from "./prompt.js";
import type { AnswerEvent } from "./answer.js";
import type { Result, Results } from "./result.js";
import type { Conversation, VisibleSource } from "./session.js";

type Saved = { id: string; result: Result };
type Request = { nome: string; filtros?: Input; esquema?: boolean };
export type Events = (event: AnswerEvent) => Promise<void>;
export async function load(
  conversation: Conversation,
  { ids, signal }: { ids: readonly string[]; signal: AbortSignal },
): Promise<Results> {
  const results: Results = new Map();
  for (const id of ids) {
    signal.throwIfAborted();
    results.set(id, await conversation.result(id));
  }
  return results;
}

// jsonSchema describes the input to the model but does not validate JSON at runtime.
function objectInput<Args extends object>(definition: Input): Schema<Args> {
  return jsonSchema<Args>(definition, {
    validate: (value) =>
      value !== null && typeof value === "object" && !Array.isArray(value)
        ? { success: true, value: value as Args }
        : { success: false, error: new Error("Expected a tool input object") },
  });
}
const readSchema: Input = {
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
    previous: Set<string>;
  },
): ToolSet {
  const { events, signal, calls, results, abort, catalog } = state;
  async function execute(input: Input, run: () => Promise<Saved>): Promise<object> {
    try {
      signal.throwIfAborted();
      const { id, result } = await run();
      if (signal.aborted) await conversation.discard([id]);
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
    inputSchema: objectInput<Request>(readSchema),
    strict: false,
    execute: (request) =>
      execute(request, async () => {
        if (!catalog.some((source) => source.key === request.nome))
          throw new SourceError("Ainda não consulto esse assunto.");
        const subject = sourceLabels(catalog)[request.nome]?.subject;
        await events({ type: "reading", source: request.nome, ...(subject ? { subject } : {}) });
        return conversation.read(request);
      }),
  });
  const calcular = tool({
    description: description("ladder"),
    inputSchema: objectInput<Input>(schema("ladder")),
    strict: false,
    execute: (input) =>
      execute(input, async () => {
        await events({ type: "calculating" });
        const ids = Array.isArray(input.ids)
          ? input.ids.filter(
              (id): id is string =>
                typeof id === "string" && (results.has(id) || state.previous.has(id)),
            )
          : [];
        const checked = await load(conversation, { ids, signal });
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
          if (error instanceof SourceError) throw error;
          if (error instanceof AmbiguousColumn || error instanceof UnusedResults)
            throw new SourceError(error.message);
          throw new SourceError("Não consegui concluir o cálculo. Verifique os dados e os passos.");
        }
        return conversation.keep(result, ids);
      }),
  });
  return { consultar, calcular };
}
