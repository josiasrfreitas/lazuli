import type { ToolDetail } from "./answer.js";
import { CalculationError } from "./codes.js";
import { OutOfScope } from "./calculation/coverage.js";
import { VerificationUnavailable } from "./calculation/verification-unavailable.js";
import { AmbiguousColumn } from "./calculation/ambiguous-column.js";
import {
  describeCalculation,
  describeRead,
  note,
  SchemaReply,
  toolCode,
  type ToolRecord,
} from "./record.js";
import { jsonSchema, tool, type Schema, type ToolSet } from "ai";
import { calculate, description, schema } from "./calculation/index.js";
import { UnusedResults } from "./calculation/unused-results.js";
import { Busy } from "./calculation/busy.js";
import type { Input } from "./calculation/contract.js";
import { SourceError } from "./sources/contract.js";
import { sourceLabels } from "./presentation.js";
import { briefView, view } from "./prompt.js";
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
type Execute = (
  input: Input,
  how: { run: () => Promise<Saved>; about: Pick<ToolRecord, "tool"> },
) => Promise<object>;
/** Whole lists shown in one answer, in characters. Past it, many small ones would fill the request. */
const shownLimit = 60_000;
function viewer(): typeof view {
  let shown = 0;
  return (id, result) => {
    const reply = shown > shownLimit ? briefView(id, result) : view(id, result);
    shown += JSON.stringify(reply).length;
    return reply;
  };
}
function executor(conversation: Conversation, state: State): Execute {
  const { signal, calls, results, abort } = state;
  const show = viewer();
  return async function execute(input: Input, { run, about }) {
    const startedAt = performance.now();
    const record = (end: Omit<ToolRecord, "tool" | "duration_ms">, message?: string): void => {
      const duration_ms = Math.round(performance.now() - startedAt);
      note(() => state.record({ ...about, ...end, duration_ms }));
      note(() => state.detail?.(detailOf({ about, end, input, duration_ms, message })));
    };
    try {
      signal.throwIfAborted();
      const { id, result } = await run();
      if (signal.aborted) await conversation.discard([id]);
      signal.throwIfAborted();
      calls.set(id, input);
      results.set(id, result);
      record({ outcome: "ok", rows: result.total });
      return show(id, result);
    } catch (error) {
      if (error instanceof SourceError) {
        record(
          error instanceof SchemaReply
            ? { outcome: "schema" }
            : { outcome: "refused", code: toolCode(error, "read_refused") },
          error.message,
        );
        return { erro: error.message };
      }
      const code = error instanceof Error ? toolCode(error) : undefined;
      const told = "Não consegui concluir.";
      record({ outcome: "failed", ...(code ? { code } : {}) }, told);
      abort.abort(error);
      return { erro: told };
    }
  };
}
type State = {
  events: Events;
  signal: AbortSignal;
  calls: Map<string, Input>;
  results: Results;
  abort: AbortController;
  catalog: readonly VisibleSource[];
  previous: Set<string>;
  /** Keeps what a call did, in codes, for the log. */
  record: (call: ToolRecord) => void;
  /** Keeps the whole call for the developer's details, when they are asked for. */
  detail?: ((call: ToolDetail) => void) | undefined;
};
type Detailed = {
  about: Pick<ToolRecord, "tool">;
  end: Omit<ToolRecord, "tool" | "duration_ms">;
  input: Input;
  duration_ms: number;
  message: string | undefined;
};
function detailOf({ about, end, input, duration_ms, message }: Detailed): ToolDetail {
  return {
    tool: about.tool,
    input: JSON.stringify(input, null, 2),
    outcome: end.outcome,
    ...(end.code ? { code: end.code } : {}),
    ...(message ? { message } : {}),
    ...(end.rows === undefined ? {} : { rows: end.rows }),
    duration_ms,
  };
}
export function tools(conversation: Conversation, state: State): ToolSet {
  const { events, signal, results, catalog } = state;
  const execute = executor(conversation, state);
  const consultar = tool({
    description: "Leia uma lista. Esquema opcional para descobrir entradas.",
    inputSchema: objectInput<Request>(readSchema),
    strict: false,
    execute: (request) =>
      execute(request, {
        about: describeRead(catalog, request),
        run: async () => {
          if (!catalog.some((source) => source.key === request.nome))
            throw new SourceError("Ainda não consulto esse assunto.", "read_unknown_list");
          const subject = sourceLabels(catalog)[request.nome]?.subject;
          await events({ type: "reading", source: request.nome, ...(subject ? { subject } : {}) });
          return conversation.read(request);
        },
      }),
  });
  const calcular = tool({
    description: description("ladder"),
    inputSchema: objectInput<Input>(schema("ladder")),
    strict: false,
    execute: (input) =>
      execute(input, {
        about: describeCalculation(input),
        run: async () => {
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
            throw calculationFeedback(error);
          }
          return conversation.keep(result, ids);
        },
      }),
  });
  return { consultar, calcular };
}

function calculationFeedback(error: Error): SourceError {
  // Only calculator-authored diagnostics may reach the provider. A wrapper
  // or an unexpected exception can contain raw data or SQL.
  const reason = error.cause instanceof CalculationError ? error.cause : error;
  if (reason instanceof OutOfScope)
    return new SourceError(
      "O filtro está fora do recorte. Consulte a lista de novo com os filtros pedidos antes de calcular. Fora do recorte não significa zero.",
      "calc_out_of_scope",
    );
  if (
    reason instanceof CalculationError ||
    reason instanceof AmbiguousColumn ||
    reason instanceof UnusedResults ||
    reason instanceof VerificationUnavailable
  )
    return new SourceError(
      "Não consegui concluir o cálculo. " + reason.message,
      toolCode(reason, "calc_refused"),
    );
  return new SourceError(
    "Não consegui concluir o cálculo. Verifique os dados e os passos.",
    toolCode(error, "calc_refused"),
  );
}
