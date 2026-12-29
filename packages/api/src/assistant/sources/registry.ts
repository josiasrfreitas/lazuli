import type { DatabaseClient, TransactionClient } from "@lazuli/db";
import { createServiceLogger, safeError } from "@lazuli/logging";
import { TRPCError } from "@trpc/server";
import { holdsCapability, isAdministrator } from "../../trpc/rbac.js";
import type { JsonValue } from "../../catalog/definition.js";
import type { Result, Row } from "../result.js";
import {
  isReference,
  normalize,
  type Column,
  limit,
  SourceError,
  type ReadContext,
  type Source,
  type References,
} from "./contract.js";
import { planFilters } from "./filters.js";
const denied = "Sem acesso.";
const logger = createServiceLogger("web");
type Failure = { request_id: string; source: string; error_code: string; duration_ms: number };
type Session = {
  db: DatabaseClient;
  requestId: string;
  now: Date;
  references: References;
  authorize: (
    tx: TransactionClient,
  ) => Promise<{ actor: ReadContext["actor"]; paths: ReadonlySet<string> }>;
};
export type Request = { nome: string; filtros?: Record<string, JsonValue>; esquema?: boolean };
type Reply =
  | { status: "ok"; result: Result }
  | { status: "feedback"; message: string }
  | { status: "error"; message: string };

function describe(source: Source): string {
  const codes = { date: "d", number: "n", boolean: "b", text: "t" };
  const schema = Object.fromEntries(
    Object.entries(source.columns).map(([key, column]) => [key, codes[column.type]]),
  );
  return (
    source.meaning + " Use de e ate inclusivos ou igualdade em coluna. " + JSON.stringify(schema)
  );
}

// Keep wire order and the original text fallback for all-null columns.
function resultColumns(source: Source, rows: Row[]): Result["columns"] {
  const [first] = rows;
  return Object.keys(first ?? source.columns).map((name) => {
    const column = source.columns[name];
    if (!column) throw new Error("Unknown result column");
    const type = !first || rows.some((row) => row[name] !== null) ? column.type : "text";
    return { name, type, ...(column.unit === "reais" ? { unit: "reais" } : {}) };
  });
}

/** The units the model is not told, kept so that counts and hours can be added up and compared. */
function hiddenMeasures({ columns }: Source): Pick<Result, "measures"> {
  const numbers = Object.entries(columns).filter(
    ([, { type, unit }]) => type === "number" && unit !== "reais",
  );
  if (numbers.length === 0) return {};
  return { measures: Object.fromEntries(numbers.map(([name, { unit }]) => [name, unit])) };
}

function validateRows(source: Source, rows: Row[]): void {
  const keys = Object.keys(source.columns);
  for (const row of rows) {
    if (Object.keys(row).length !== keys.length) throw new Error("Unexpected source projection");
    for (const key of keys) {
      validateCell({ source, row }, key);
    }
  }
}
function validateCell({ source, row }: { source: Source; row: Row }, key: string): void {
  const value = row[key];
  const column = source.columns[key];
  if (!column || !Object.hasOwn(row, key)) throw new Error("Missing column");
  if (value === null) return;
  if (typeof value !== (column.type === "date" || column.type === "text" ? "string" : column.type))
    throw new Error("Unexpected source type");
  if (column.unit === "reference" && !isReference(value)) throw new Error("Unmasked reference");
}

function visibleColumn(column: Column, actor: ReadContext["actor"]): Column {
  if (!column.visibleValues || !column.acceptedValues) return column;
  const acceptedValues = column.visibleValues(actor);
  const valueLabels = Object.fromEntries(
    Object.entries(column.valueLabels).filter(([value]) => acceptedValues.includes(value)),
  );
  return { ...column, acceptedValues, valueLabels };
}

function checkFilterAccess(
  { source, visible }: { source: Source; visible: Source },
  filters: NonNullable<Request["filtros"]>,
): void {
  for (const [key, value] of Object.entries(filters)) {
    if (!Object.hasOwn(source.columns, key)) continue;
    const field = visible.columns[key];
    if (!field) throw new SourceError(denied, "read_no_access");
    if (!field.visibleValues || typeof value !== "string") continue;
    const keyValue = normalize(value);
    const original = source.columns[key]!;
    const match = original.acceptedValues?.find(
      (option) =>
        normalize(option) === keyValue || normalize(original.valueLabels[option]!) === keyValue,
    );
    if (match && !field.acceptedValues?.includes(match))
      throw new SourceError(denied, "read_no_access");
  }
}

// A result is itself input to arbitrary grouping in both calculation engines.
// Restrict it to the intersection before schema discovery, filtering or handoff.
export function permitted(source: Source, actor: ReadContext["actor"]): Source {
  const fields = Object.entries(source.columns).filter(([, column]) => {
    const { read, filter, group } = column.access;
    return holdsCapability(actor, ...read, ...filter, ...group);
  });
  const columns = Object.fromEntries(
    fields.map(([key, column]) => [key, visibleColumn(column, actor)]),
  );
  if (!Object.hasOwn(columns, source.date.column)) throw new TRPCError({ code: "FORBIDDEN" });
  const { teacherMeaning, ...base } = source;
  const meaning =
    columns.professor && teacherMeaning ? source.meaning + " " + teacherMeaning : source.meaning;
  return {
    ...base,
    columns,
    meaning,
  };
}

async function execute(
  session: Session,
  { source, request }: { source: Source; request: Request },
): Promise<Reply> {
  return session.db.$transaction(
    async (tx): Promise<Reply> => {
      await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
      return querySource({ tx, session }, { source, request });
    },
    { timeout: 2000 },
  );
}

// Count only the selected, projected references. A person can appear on many
// rows, and a missing reference is not another person.
function distinctPeople(source: Source, rows: Row[]): string[] {
  const counts: string[] = [];
  for (const [key, column] of Object.entries(source.columns)) {
    if (column.filter !== "person") continue;
    const values = rows.map((row) => row[key]).filter((value) => typeof value === "string");
    const count = new Set(values).size;
    if (count && count < rows.length) counts.push(key + "=" + String(count));
  }
  return counts.length > 0
    ? ["Pessoas distintas por coluna, sem nulos: " + counts.join(", ") + "."]
    : [];
}

export async function querySource(
  { tx, session }: { tx: TransactionClient; session: Session },
  { source, request }: { source: Source; request: Request },
): Promise<Reply> {
  const { actor, paths } = await session.authorize(tx);
  if (
    !isAdministrator(actor) ||
    actor.client !== "chat" ||
    !holdsCapability(actor, ...source.capabilities) ||
    !source.paths.every((path) => paths.has(path))
  )
    throw new TRPCError({ code: "FORBIDDEN" });
  const visible = permitted(source, actor);
  if (request.esquema) return { status: "feedback", message: describe(visible) };
  checkFilterAccess({ source, visible }, request.filtros ?? {});
  const { references, now } = session;
  const stageCodes = new Set<string>();
  const plan = planFilters(
    { source: visible, refs: references, stageCodes },
    request.filtros ?? {},
  );
  const { from, to } = plan;
  const personIds = new Map<string, readonly string[]>();
  for (const [field, token] of plan.people) personIds.set(field, references.personIds(token));
  const input = await source.query({
    personIds,
    stageCodes,
    tx,
    actor,
    now,
    references,
    from,
    to,
    columns: new Set(Object.keys(visible.columns)),
  });
  validateRows(source, input);
  const range = input.filter((row) => {
    const value = row[source.date.column];
    return (
      (!from && !to) ||
      (typeof value === "string" && (!from || value >= from) && (!to || value <= to))
    );
  });
  if (range.length > limit)
    throw new SourceError(
      "Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).",
      "read_too_many_rows",
    );
  const projected = range.map((row) =>
    Object.fromEntries(Object.entries(row).filter(([key]) => Object.hasOwn(visible.columns, key))),
  );
  const { base, rows, filters, notes } = plan.select(projected);
  return {
    status: "ok",
    result: {
      name: source.key,
      rows,
      columns: resultColumns(visible, base),
      ...hiddenMeasures(visible),
      total: rows.length,
      cut: false,
      filters,
      meaning: [source.meaning, ...notes, ...distinctPeople(visible, rows)].join(" "),
    },
  };
}

function logFailure(failure: Failure): void {
  logger.error(failure, "Assistant source read failed");
}
export function createRegistry(
  sources: readonly Source[],
  report = logFailure,
): (session: Session, request: Request) => Promise<Reply> {
  const registry = new Map<string, Source>();
  for (const source of sources) {
    if (
      registry.has(source.key) ||
      source.columns[source.date.column]?.type !== "date" ||
      source.paths.length === 0
    )
      throw new Error("Invalid source definition");
    registry.set(source.key, source);
  }
  return async (session: Session, request: Request): Promise<Reply> => {
    const start = performance.now();
    const source = registry.get(request.nome);
    try {
      if (!source) throw new TRPCError({ code: "FORBIDDEN" });
      return await execute(session, { source, request });
    } catch (error) {
      const cause = error instanceof Error ? error : null;
      report({
        request_id: session.requestId,
        source: source?.key ?? "unknown",
        error_code: failureCode(cause),
        duration_ms: Math.round(performance.now() - start),
      });
      return refusal(cause);
    }
  };
}
function refusal(error: Error | null): Reply {
  if (error instanceof SourceError) return { status: "feedback", message: error.message };
  if (error instanceof TRPCError && error.code === "FORBIDDEN")
    return { status: "feedback", message: denied };
  return {
    status: "error",
    message: "Consulta inválida. Peça esquema:true ou reveja os filtros.",
  };
}

function failureCode(error: Error | null): string {
  if (error instanceof SourceError) return "INVALID_INPUT";
  const failure = safeError(error instanceof TRPCError ? (error.cause ?? error) : error);
  return failure.error_code ?? "READ_FAILED";
}
