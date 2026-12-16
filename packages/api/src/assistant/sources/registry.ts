import type { DatabaseClient, TransactionClient } from "@lazuli/db";
import { createServiceLogger, safeError } from "@lazuli/logging";
import { TRPCError } from "@trpc/server";
import { holdsCapability, isAdministrator } from "../../trpc/rbac.js";
import type { Result, Row } from "../result.js";
import { limit, SourceError, type ReadContext, type Source, type References } from "./contract.js";
import { planFilters } from "./filters.js";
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
type Request = { nome: string; filtros?: Record<string, unknown>; esquema?: boolean };
type Reply =
  | { status: "ok"; result: Result }
  | { status: "feedback"; message: string }
  | { status: "error"; message: string };

function describe(source: Source) {
  const codes = { date: "d", number: "n", boolean: "b", text: "t" };
  const schema = Object.fromEntries(
    Object.entries(source.columns).map(([key, column]) => [key, codes[column.type]]),
  );
  return (
    source.meaning + " Use de e ate inclusivos ou igualdade em coluna. " + JSON.stringify(schema)
  );
}

// Keep wire order and the original text fallback for all-null columns.
function resultColumns(source: Source, rows: Row[]) {
  const [first] = rows;
  if (!first)
    return Object.entries(source.columns).map(([name, column]) => ({ name, type: column.type }));
  return Object.keys(first).map((name) => {
    const column = source.columns[name];
    if (!column) throw new Error("Unknown result column");
    const type = rows.some((row) => row[name] != null) ? column.type : "text";
    return { name, type, ...(column.unit === "reais" ? { unit: "reais" } : {}) };
  });
}

function validateRows(source: Source, rows: Row[]) {
  const keys = Object.keys(source.columns);
  for (const row of rows) {
    if (Object.keys(row).length !== keys.length) throw new Error("Unexpected source projection");
    for (const key of keys) {
      const value = row[key];
      const column = source.columns[key];
      if (!column || !Object.hasOwn(row, key)) throw new Error("Missing column");
      if (value === null) continue;
      if (
        typeof value !== (column.type === "date" || column.type === "text" ? "string" : column.type)
      )
        throw new Error("Unexpected source type");
      if (column.unit === "reference" && !/^[A-Z]+_\d+$/u.test(String(value)))
        throw new Error("Unmasked reference");
    }
  }
}

// A result is itself input to arbitrary grouping in both calculation engines.
// Restrict it to the intersection before schema discovery, filtering or handoff.
function permitted(source: Source, actor: ReadContext["actor"]) {
  const fields = Object.entries(source.columns).filter(([, column]) => {
    const { read, filter, group } = column.access;
    return holdsCapability(actor, ...read, ...filter, ...group);
  });
  const columns = Object.fromEntries(fields);
  if (!Object.hasOwn(columns, source.date.column)) throw new TRPCError({ code: "FORBIDDEN" });
  return { ...source, columns };
}

async function execute(session: Session, source: Source, request: Request): Promise<Reply> {
  return session.db.$transaction(async (tx): Promise<Reply> => {
    await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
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
    const { references, now } = session;
    const plan = planFilters(visible, request.filtros ?? {}, references);
    const { from, to } = plan;
    const input = await source.query({ tx, actor, now, references, from, to });
    validateRows(source, input);
    const range = input.filter((row) => {
      const value = row[source.date.column];
      return (
        (!from && !to) ||
        (typeof value === "string" && (!from || value >= from) && (!to || value <= to))
      );
    });
    if (range.length > limit)
      throw new SourceError("Mais de 5000 linhas. Restrinja o período com de e ate (AAAA-MM-DD).");
    const projected = range.map((row) =>
      Object.fromEntries(
        Object.entries(row).filter(([key]) => Object.hasOwn(visible.columns, key)),
      ),
    );
    const { base, rows, filters } = plan.select(projected);
    return {
      status: "ok",
      result: {
        name: source.key,
        rows,
        columns: resultColumns(visible, base),
        total: rows.length,
        cut: false,
        filters,
        meaning: source.meaning,
      },
    };
  });
}

function logFailure(failure: Failure) {
  logger.error(failure, "Assistant source read failed");
}
export function createRegistry(sources: readonly Source[], report = logFailure) {
  const registry = new Map<string, Source>();
  for (const source of sources) {
    if (
      registry.has(source.key) ||
      source.columns[source.date.column]?.type !== "date" ||
      !source.paths.length
    )
      throw new Error("Invalid source definition");
    registry.set(source.key, source);
  }
  return async (session: Session, request: Request): Promise<Reply> => {
    const start = performance.now();
    const source = registry.get(request.nome);
    try {
      if (!source) throw new TRPCError({ code: "FORBIDDEN" });
      return await execute(session, source, request);
    } catch (error) {
      const failure = safeError(error instanceof TRPCError ? (error.cause ?? error) : error);
      report({
        request_id: session.requestId,
        source: source?.key ?? "unknown",
        error_code:
          error instanceof SourceError ? "INVALID_INPUT" : (failure.error_code ?? "READ_FAILED"),
        duration_ms: Math.round(performance.now() - start),
      });
      if (error instanceof SourceError) return { status: "feedback", message: error.message };
      if (error instanceof TRPCError && error.code === "FORBIDDEN")
        return { status: "feedback", message: "Sem acesso." };
      return {
        status: "error",
        message: "Consulta inválida. Peça esquema:true ou reveja os filtros.",
      };
    }
  };
}
