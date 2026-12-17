import path from "node:path";

import { jsonSchema, tool, type ToolSet } from "ai";

import { AmbiguousColumn } from "../../src/assistant/calculation/ambiguous-column.js";
import { Busy } from "../../src/assistant/calculation/busy.js";
import type { Input } from "../../src/assistant/calculation/contract.js";
import { OutOfScope } from "../../src/assistant/calculation/coverage.js";
import { calculate, description, schema } from "../../src/assistant/calculation/index.js";
import { UnusedResults } from "../../src/assistant/calculation/unused-results.js";
import { VerificationUnavailable } from "../../src/assistant/calculation/verification-unavailable.js";
import { view } from "../../src/assistant/prompt.js";
import type { Result, Results } from "../../src/assistant/result.js";
import type { Conversation } from "../../src/assistant/session.js";
import { SourceError } from "../../src/assistant/sources/contract.js";
import { load } from "../../src/assistant/tools.js";

/*
 * The engine's `calcular` with two additions of the bench: every call is written down, with the
 * reason a failed one had, and a switch lets the model read that reason instead of "I could not".
 */

/** What happened to one call: the total of rows, or what the model was told and why. */
export type Traced = {
  tool: string;
  input: Input;
  id?: string;
  total?: number;
  told?: string;
  reason?: string;
};
type State = {
  conversation: Conversation;
  results: Results;
  calls: Map<string, Input>;
  previous: ReadonlySet<string>;
  signal: AbortSignal;
  abort: AbortController;
  trace: Traced[];
  /** Whether the model is told why a calculation failed. */
  reasons: boolean;
};

const GENERIC = "Não consegui concluir o cálculo. Verifique os dados e os passos.";
const reasonLimit = 400;
const ours = [AmbiguousColumn, UnusedResults, OutOfScope, VerificationUnavailable, Busy];
const folder = path.join("src", "assistant", "calculation");

/**
 * A message of the calculation's own, and not one of SQLite, JSON or the runtime: thrown as a plain
 * error from one of its files. What SQLite says never gets here; its process answers with a class
 * and, for a column, a table or a function, the identifier the model wrote.
 */
function written(error: Error): boolean {
  if (ours.some((kind) => error instanceof kind)) return true;
  const [, first = ""] = error.stack?.split(/\n\s+at /u) ?? [];
  return error.constructor === Error && !("code" in error) && first.includes(folder);
}
function rootOf(error: Error): Error {
  return error.cause instanceof Error ? rootOf(error.cause) : error;
}
/** The reason in the calculation's words, or only its class; never longer than it has to be. */
export function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return "Falha de cálculo.";
  const root = rootOf(error);
  return written(root) ? root.message.slice(0, reasonLimit) : `Falha de cálculo (${root.name}).`;
}

function idsOf(input: Input, { results, previous }: State): string[] {
  if (!Array.isArray(input.ids)) return [];
  return input.ids.filter(
    (id): id is string => typeof id === "string" && (results.has(id) || previous.has(id)),
  );
}
async function run(input: Input, state: State): Promise<{ id: string; result: Result }> {
  const { conversation, signal } = state;
  signal.throwIfAborted();
  const ids = idsOf(input, state);
  const results = await load(conversation, { ids, signal });
  const result = await calculate(input, { results, engine: "ladder", groups: new Map(), signal });
  return conversation.keep(result, ids);
}

/** What the engine in use tells the model. */
function toldToday(error: unknown): string {
  const said =
    error instanceof SourceError ||
    error instanceof AmbiguousColumn ||
    error instanceof UnusedResults;
  return said ? error.message : GENERIC;
}
async function fail(
  error: unknown,
  { input, state }: { input: Input; state: State },
): Promise<{ erro: string }> {
  const { signal, abort, conversation, trace, reasons } = state;
  if (signal.aborted || error instanceof Busy || !(error instanceof Error)) {
    trace.push({ tool: "calcular", input, told: "Não consegui concluir.", reason: "parada" });
    abort.abort(error);
    return { erro: "Não consegui concluir." };
  }
  // The mask of a question takes the word after "contém" for a name being looked for.
  const reason = await conversation.mask(reasonOf(error).replace("contém apenas", "traz só"));
  const told = reasons && !(error instanceof SourceError) ? reason : toldToday(error);
  trace.push({ tool: "calcular", input, told, reason });
  return { erro: told };
}

export function calcular(state: State): ToolSet[string] {
  return tool({
    description: description("ladder"),
    inputSchema: jsonSchema<Input>(schema("ladder"), {
      validate: (value) =>
        value !== null && typeof value === "object" && !Array.isArray(value)
          ? { success: true, value: value as Input }
          : { success: false, error: new Error("Expected a tool input object") },
    }),
    strict: false,
    execute: async (input) => {
      try {
        const { id, result } = await run(input, state);
        state.calls.set(id, input);
        state.results.set(id, result);
        state.trace.push({ tool: "calcular", input, id, total: result.total });
        return view(id, result);
      } catch (error) {
        return fail(error, { input, state });
      }
    },
  });
}

/** Writes down the calls of a tool the bench takes from the engine as it is. */
export function traced(
  name: string,
  { tool: original, state }: { tool: ToolSet[string]; state: State },
): ToolSet[string] {
  const { execute } = original;
  if (!execute) return original;
  return {
    ...original,
    execute: async (input: Input, options: Parameters<typeof execute>[1]) => {
      const told = (await execute(input, options)) as { id?: string; erro?: string };
      const { id, erro } = told;
      const total = id ? state.results.get(id)?.total : undefined;
      state.trace.push({
        tool: name,
        input,
        ...(id ? { id } : {}),
        ...(total === undefined ? {} : { total }),
        ...(erro ? { told: erro } : {}),
      });
      return told;
    },
  } as ToolSet[string];
}
