import { chartForms, type AnswerFailure, type ChartForm } from "./answer.js";
import { AmbiguousColumn } from "./calculation/ambiguous-column.js";
import { Busy } from "./calculation/busy.js";
import { OutOfScope } from "./calculation/coverage.js";
import { UnusedResults } from "./calculation/unused-results.js";
import { VerificationUnavailable } from "./calculation/verification-unavailable.js";
import { CalculationError, type PieceCode, type ToolCode } from "./codes.js";
import type { Input } from "./calculation/contract.js";
import type { VisibleSource } from "./session.js";
import { SourceError } from "./sources/contract.js";

/*
 * What an answer did, for the log. Every field is a number, a code or a name written in this
 * repository: never the question, the answer, SQL, an alias, a filter's value or a free message.
 * What the model writes in a name's place is recorded as "unknown".
 */
const unknown = "unknown";
export type ToolRecord = {
  tool: "read" | "calculate";
  list?: string;
  filters?: string[];
  engine?: "steps" | "sql" | typeof unknown;
  outcome: "ok" | "refused" | "failed" | "schema";
  code?: ToolCode;
  rows?: number;
  duration_ms: number;
};
export type PieceRecord = {
  attempt: number;
  type: "text" | "chart" | "table" | "numbers" | typeof unknown;
  form?: ChartForm | typeof unknown;
  outcome: "accepted" | "adapted" | "refused";
  code?: PieceCode;
};
export type AnswerRecord = {
  steps: number;
  /** Why the model was asked to write the answer again. */
  repair?: "refused_piece" | "unknown_alias";
  /** Which attempt reached the person. */
  delivered?: number;
  /** A fixed text took the place of an answer left without any piece. */
  fallback: boolean;
  tools: ToolRecord[];
  pieces: PieceRecord[];
};
export type AnswerOutcome = "delivered" | "cancelled" | AnswerFailure;

/** Writes to the record. A record that fails never stops or changes an answer. */
export function note(write: () => void): void {
  try {
    write();
  } catch {
    return;
  }
}
/** A list that is read as the schema of a source, not as rows. */
export class SchemaReply extends SourceError {}

export function newRecord(): AnswerRecord {
  return { steps: 0, fallback: false, tools: [], pieces: [] };
}

const periodFilters = ["de", "ate", "nomeComeca", "nomeContem", "campoNome"];
/** The names the source knows. A name the model made up could carry anything, so it is not kept. */
function filterNames(source: VisibleSource | undefined, filters: Input): string[] {
  const known = new Set([...periodFilters, ...(source?.columns ?? []).map(({ name }) => name)]);
  return [...new Set(Object.keys(filters).map((name) => (known.has(name) ? name : unknown)))];
}
export function describeRead(
  catalog: readonly VisibleSource[],
  request: { nome: string; filtros?: Input },
): Pick<ToolRecord, "tool" | "list" | "filters"> {
  const source = catalog.find(({ key }) => key === request.nome);
  return {
    tool: "read",
    list: source?.key ?? unknown,
    filters: filterNames(source, request.filtros ?? {}),
  };
}
export function describeCalculation(input: Input): Pick<ToolRecord, "tool" | "engine"> {
  const { motor } = input;
  return { tool: "calculate", engine: motor === "steps" || motor === "sql" ? motor : unknown };
}

const classes = [
  [Busy, "calc_busy"],
  [OutOfScope, "calc_out_of_scope"],
  [UnusedResults, "calc_unused_result"],
  [AmbiguousColumn, "calc_ambiguous_column"],
  [VerificationUnavailable, "calc_unavailable"],
] as const;
/** The code of the first error that has one, from the outside in. */
export function toolCode(error: Error, fallback: ToolCode): ToolCode;
export function toolCode(error: Error): ToolCode | undefined;
export function toolCode(error: Error, fallback?: ToolCode): ToolCode | undefined {
  const seen = new Set<Error>();
  let current: Error | undefined = error;
  let code: ToolCode | undefined;
  while (current && !seen.has(current)) {
    seen.add(current);
    const item: Error = current;
    if (item instanceof CalculationError) return item.code;
    const known = classes.find(([type]) => item instanceof type);
    if (known) return known[1];
    if (item instanceof SourceError) code ??= item.code;
    current = item.cause instanceof Error ? item.cause : undefined;
  }
  return code ?? fallback;
}

type Raw = { type?: string | undefined; form?: string | undefined };
/** What was asked for, read from a piece that may not even be valid. */
export function describePiece(value: Raw): Pick<PieceRecord, "type" | "form"> {
  const { type, form } = value;
  if (type === "text" || type === "table" || type === "numbers") return { type };
  if (type !== "chart") return { type: unknown };
  return { type, form: chartForms.find((item) => item === form) ?? unknown };
}
