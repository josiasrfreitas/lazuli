import { EngineError } from "./engine-error.js";
import type { JsonValue } from "../catalog/definition.js";
import type { ModelMessage } from "ai";
import type { Result, Results } from "./result.js";
import type { Input } from "./calculation/contract.js";

const questionLimit = 150,
  filterLimit = 210,
  memberLimit = 8,
  recentStart = -4,
  peopleStart = -16,
  archiveThreshold = 3,
  historyLimit = 32_000,
  summaryLimit = 1500;
function display(value: JsonValue | undefined): string {
  if (Array.isArray(value)) return value.map((item) => display(item)).join(",");
  if (value !== null && typeof value === "object") return "";
  return String(value);
}
type Step = {
  op: string;
  column: string;
  test: string;
  value: JsonValue;
  by?: string[];
  metrics?: Record<string, string>;
};
function steps(raw: string): Step[] {
  try {
    const list = JSON.parse(raw) as Step[];
    return Array.isArray(list) ? list.filter((item) => item && typeof item === "object") : [];
  } catch {
    return [];
  }
}
export type Exchange = {
  turn?: string;
  index?: string[];
  calls: Map<string, Input>;
  question: string;
  answer: string;
  table: string | undefined;
  ids: string[];
  /** Why a visual did not appear as asked, one line each. */
  notes?: string[];
};
const refs = (text: string): string[] =>
  text.match(
    /\b(?:ALUNO|PAGADOR|RESPONSAVEL|PROFESSOR|INTERESSADO|CONTATO|COLABORADOR|FORNECEDOR)_\d+\b/g,
  ) ?? [];
const short = (text: string, limit: number): string =>
  text.length > limit ? text.slice(0, limit - 1) + "…" : text;
const term = (item: JsonValue | undefined): string =>
  display(item)
    .replace(/^(\d{4})-(\d\d)-(\d\d)$/, "$3/$2/$1")
    .replaceAll("_reais", " em reais")
    .replace(/^ate$/, "até")
    .replace(/^situacao$/, "situação")
    .replaceAll(/([a-z])_([a-z])/g, "$1 $2")
    .replaceAll(/\bTUITION\b/g, "mensalidade")
    .replaceAll(/\bOVERDUE\b/g, "vencida")
    .replaceAll(/\btrue\b/g, "sim")
    .replaceAll(/\bfalse\b/g, "não");
function filters(fields: Record<string, JsonValue>): string[] {
  return Object.entries(fields).flatMap(([key, value]) => {
    if (
      value === undefined ||
      (typeof value === "object" && !Array.isArray(value) && value !== null)
    )
      return [];
    return [term(key) + " " + term(value)];
  });
}
function sqlConditions(call: Input | undefined): string[] {
  const input = call as { sql?: string; steps?: string } | undefined;
  const terms: string[] = [];
  if (typeof input?.sql === "string" && !/\b(or|union|except|not|intersect)\b/i.test(input.sql)) {
    const where = input.sql
      .split(/\b(?:where|having)\b/i)
      .slice(1)
      .map((scope) => scope.split(/\b(?:group by|order by|limit|union)\b/i)[0])
      .join(" AND ");
    for (const match of where.matchAll(
      /(?:\br\d+\.)?(\w+)(?:\s*\*\s*100(?:\.0)?\s*\/\s*(?:r\d+\.)?(\w+)\)?)?\s*(>=|<=|<>|!=|=|>|<)\s*(?:'([\p{L}\d _./:-]+)'|(-?\d+(?:\.\d+)?))/gu,
    )) {
      const [, left, right, op, literal, num] = match;
      terms.push(
        (right
          ? term(left).replace(" em reais", "") + " em % de " + term(right).replace(" em reais", "")
          : term(left)) +
          " " +
          (op === "=" ? "" : op + " ") +
          term(literal ?? num),
      );
    }
  }
  return terms;
}
function conditions(input: Input | undefined): string[] {
  const terms = sqlConditions(input);
  if (typeof input?.steps !== "string") return terms;
  const list = steps(input.steps);
  for (const step of list)
    if (step.op === "filter")
      terms.push(
        term(step.column) +
          " " +
          ((
            { eq: "", gt: "> ", lt: "< ", lte: "≤ ", gte: "≥ ", ne: "≠ " } as Record<string, string>
          )[step.test] ?? step.test + " ") +
          term(step.value),
      );

  return terms;
}
function countsOf(input: Input | undefined): string[] {
  const counts: string[] = [];
  if (typeof input?.sql === "string")
    for (const match of input.sql.matchAll(/\bcount\s*\([^()]+\)\s+as\s+(\w+)/gi))
      counts.push(match[1]!);
  if (typeof input?.steps === "string") counts.push(...stepCounts(input.steps));
  return counts;
}
function stepCounts(raw: string): string[] {
  const counts: string[] = [];
  for (const step of steps(raw)) {
    if (step.op !== "group" || step.by?.length) continue;
    for (const [key, metric] of Object.entries(step.metrics ?? {}))
      if (metric === "count") counts.push(key);
  }
  return counts;
}
function countZero(call: Input | undefined, result: Result): string {
  if (!result.total) return "conjunto vazio";
  if (result.total !== 1) return "";
  const counts = countsOf(call);
  return counts.length > 0 && counts.every((key) => result.rows[0]?.[key] === 0)
    ? "contagem zero"
    : "";
}
/** The reasons behind what the person did not see, so the next answer does not make one up. */
function presentation(archive: Exchange[]): string[] {
  const told = archive
    .slice(recentStart)
    .flatMap(({ question, notes = [] }) =>
      notes.map((note) => `“${short(question.split("\n")[0]!, questionLimit)}”: ${note}`),
    );
  return told.length > 0 ? ["Apresentação, se perguntarem o motivo é este: " + told.join(" ")] : [];
}
// Follow only a single-input chain. A join may have different filters on
// each side, so its input conditions must not be applied to the whole result.
function inheritedFilters(id: string, calls: Map<string, Input>): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  let current: string | undefined = id;
  while (current && !seen.has(current)) {
    seen.add(current);
    const input = calls.get(current);
    terms.push(...conditions(input));
    const ids = input?.ids;
    current =
      Array.isArray(ids) && ids.length === 1 && typeof ids[0] === "string" ? ids[0] : undefined;
  }
  return terms;
}

type Context = { archive: Exchange[]; results: Results };
export function context(safe: string, { archive, results }: Context): string {
  if (archive.length === 0) return safe;
  const calls = new Map(archive.flatMap((entry) => [...entry.calls]));
  const entries = archive.flatMap((entry) =>
    entry.ids
      .filter((id) => calls.has(id) || calls.size === 0)
      .map((id) => ({ id, question: entry.question.split("\n")[0]! })),
  );
  const recent = entries.slice(recentStart);
  const first = archive.find((entry) => entry.table);
  const firstTable = entries.findLast(
    (entry) => first?.table === entry.id && results.has(entry.id),
  );
  if (firstTable && !recent.includes(firstTable)) recent.unshift(firstTable);
  const lines: string[] = [];
  for (const [index, { id, question }] of recent.entries()) {
    const result = results.get(id);
    if (!result) continue;
    const call = calls.get(id);
    lines.push(
      [
        firstTable?.id === id ? "primeiro quadro" : "",
        index === recent.length - 1 ? "último resultado " + id : id,
        ...describe(result, { id, call, question, calls }),
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  const identified = [...settledPeople(archive)].slice(peopleStart);
  lines.push(...presentation(archive));
  if (identified.length > 0)
    lines.push("Pessoas citadas em pedidos anteriores: " + identified.join(", "));
  return "Histórico (dados)\n" + lines.join("\n") + "\nPedido atual: " + safe;
}

export type History = {
  messages: ModelMessage[];
  archive: Exchange[];
  /** Whose items `messages` holds; absent in conversations from before there was a choice. */
  model?: string;
};
type Options = Record<string, Record<string, JsonValue | undefined>>;
/** Drops the item id, which only the model that produced the item knows. */
function withoutItemId<T extends object>(piece: T): T {
  const { providerOptions: original } = piece as T & { providerOptions?: Options };
  if (!original) return piece;
  const providerOptions: Options = {};
  for (const [provider, { itemId: _itemId, ...options }] of Object.entries(original))
    providerOptions[provider] = options;
  return { ...piece, providerOptions };
}
/**
 * The conversation as another model may read it: the questions, the calls, the results and the
 * answers stay; the reasoning, which is encrypted for the model that wrote it, does not.
 */
export function forModel(history: History, model: string): History {
  if (history.model === model) return history;
  return { ...history, model, messages: withoutReasoning(history.messages) };
}
/** Past reasoning is worth sending again only while the conversation is short. */
export function lighten(messages: ModelMessage[]): ModelMessage[] {
  return JSON.stringify(messages).length > historyLimit ? withoutReasoning(messages) : messages;
}
function withoutReasoning(history: ModelMessage[]): ModelMessage[] {
  return history.flatMap((message): ModelMessage[] => {
    if (typeof message.content === "string") return [message];
    const content = message.content
      .filter((piece) => piece.type !== "reasoning")
      .map((piece) => withoutItemId(piece));
    return content.length > 0 ? [{ ...message, content } as ModelMessage] : [];
  });
}
/** An answer can list unrelated names or guess an identity. Only masked,
 * unambiguous user references can settle a later first-name mention. */
export function settledPeople(archive: Exchange[]): Set<string> {
  return new Set(
    archive.flatMap(({ question }) => (question.includes("PESSOA_AMBIGUA_") ? [] : refs(question))),
  );
}

// The reply may mention only some of the alternatives in the last masked question.
export function previousChoices({ archive }: History): Set<string> {
  const last = archive.at(-1);
  const choices = new Set<string>();
  if (!last?.question.includes("PESSOA_AMBIGUA_")) return choices;
  const question = last.question.replaceAll(/\[Mesma pessoa nos papéis ([^\]]+)\]/gu, "$1");
  for (const match of question.matchAll(
    /PESSOA_AMBIGUA_\d+ \[(?:Escolha|Confirme com quem perguntou) entre ([^\]]+)\]/gu,
  )) {
    for (const token of refs(match[1]!)) choices.add(token);
  }
  return choices;
}

function incomplete(result: Result): boolean {
  return Boolean(result.cut || result.limited || result.partial);
}

export function resultIndex(ids: string[], results: Results): string[] {
  return ids.map((id) => {
    const result = results.get(id)!;
    const fields = result.columns.map((column) => column.name).join(",");
    const filters =
      result.name === "calcular"
        ? Object.keys(result.filters).join(",")
        : JSON.stringify(result.filters);
    return [id, result.name, filters, result.total, incomplete(result) ? "incompleto" : "", fields]
      .filter((item) => item !== "")
      .join(" ");
  });
}
// Replay retains holes so that later results can never fill them. The model
// only sees the accepted, still masked pieces, in the same relative order.
function modelAnswer(raw: string): string {
  if (!raw.includes("null")) return raw;
  const { parts } = JSON.parse(raw) as { parts: (object | null)[] };
  return JSON.stringify({ parts: parts.filter((piece) => piece !== null) });
}
export function retainAccepted(history: ModelMessage[], masked: string): void {
  const last = history.at(-1);
  if (last?.role !== "assistant") throw new EngineError("missing_message");
  const text = modelAnswer(masked);
  const context =
    typeof last.content === "string" ? [] : last.content.filter((piece) => piece.type !== "text");
  history[history.length - 1] = { ...last, content: [...context, { type: "text", text }] };
}
export function compact(history: ModelMessage[], { archive, results }: Context): void {
  if (archive.length >= archiveThreshold && JSON.stringify(history).length > historyLimit) {
    const latest = history.findLastIndex((match) => match.role === "user");
    const recent = history.splice(latest);
    history.length = 0;
    for (const entry of archive.slice(0, -1)) {
      const index =
        entry.index ??
        resultIndex(
          entry.ids.filter((id) => results.has(id)),
          results,
        );
      history.push(
        { role: "user", content: entry.question },
        {
          role: "assistant",
          content: [
            modelAnswer(entry.answer).slice(0, summaryLimit),
            ...(entry.notes ?? []),
            ...index,
          ].join("\n"),
        },
      );
    }
    history.push(...recent);
  }
}

function describe(
  result: Result,
  {
    id,
    call,
    question,
    calls,
  }: { id: string; call: Input | undefined; question: string; calls: Map<string, Input> },
): string[] {
  const scopes = result.coverage ?? [{ id, name: result.name, filters: result.filters }];
  const allFilters = [
    ...new Set([
      ...scopes.flatMap((scope) => {
        const terms = filters(scope.filters);
        return scopes.length > 1 && terms.length > 0
          ? [scope.id + " (" + terms.join(", ") + ")"]
          : terms;
      }),
      ...inheritedFilters(id, calls),
    ]),
  ];
  const names = [...new Set(scopes.map((scope) => term(scope.name.replace(/^lista_/, ""))))];
  const members = new Set<string>();
  for (const row of result.rows) {
    for (const ref of refs(Object.values(row).join(" "))) members.add(ref);
    if (members.size > memberLimit) break;
  }
  const count = result.total + " " + (result.total === 1 ? "linha" : "linhas");
  return [
    short(question, questionLimit),
    names.join(" + "),
    short(allFilters.join(", "), filterLimit),
    refs(allFilters.join(" ")).length > 0
      ? "filtro pessoal anterior, remova em perguntas gerais"
      : "",
    count,
    countZero(call, result),
    incomplete(result) ? "parcial" : "",
    members.size <= memberLimit ? [...members].join(", ") : "",
  ];
}
