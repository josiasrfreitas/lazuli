import { initTRPC, TRPCError } from "@trpc/server";
import type { Capability } from "@lazuli/auth/capabilities";
import { z } from "@lazuli/validators";
import { createServiceLogger, safeError, reportError } from "@lazuli/logging";
import superjson from "superjson";

import type { Context } from "./context.js";
import { parseTrpcDevelopmentDelay, withDevelopmentTiming } from "./development-timing.js";
import { procedureOutcomeLabel } from "./procedure-labels.js";
import { assertCapability, isAdministrator, resourceScope } from "./rbac.js";
import { isCatalogReadContext } from "../catalog/read-context.js";

const isDevelopment = globalThis.process.env.NODE_ENV === "development";
const logger = createServiceLogger("web");
const developmentDelay = isDevelopment
  ? parseTrpcDevelopmentDelay(globalThis.process.env.TRPC_DEV_DELAY_MS)
  : 0;

/** Rules written for people reach the screen as a sentence, not as Zod's serialized issue list. */
function refusalMessage(error: TRPCError, fallback: string): string {
  if (error.code === "INTERNAL_SERVER_ERROR")
    return "Não foi possível concluir a operação. Tente novamente.";
  const issues = error.cause instanceof z.ZodError ? error.cause.issues : [];
  return issues.length > 0 && issues.every((issue) => issue.code === "custom")
    ? [...new Set(issues.map((issue) => issue.message))].join(" ")
    : fallback;
}

const trpc = initTRPC.context<Context>().create({
  transformer: superjson,
  errorFormatter: ({ shape, error }) => ({
    ...shape,
    message: refusalMessage(error, shape.message),
    data: {
      ...shape.data,
      stack: undefined,
      zodError:
        error.code === "BAD_REQUEST" && error.cause instanceof z.ZodError
          ? error.cause.flatten()
          : null,
    },
  }),
});

export const router = trpc.router;
export const createCallerFactory = trpc.createCallerFactory;

const timingMiddleware = trpc.middleware(async ({ next, path, type, ctx }) => {
  const started = performance.now();
  try {
    const result = await withDevelopmentTiming({
      delayMs: developmentDelay,
      log: (message) => logger.debug({ procedure: path }, message.trim()),
      next,
      path,
    });
    const fields = {
      request_id: ctx.requestId,
      user_id: ctx.staffUser?.id,
      resource: path,
      operation: httpOperation(type),
      procedure: path,
      procedure_type: type,
      duration_ms: Math.round(performance.now() - started),
      staff_user_id: ctx.staffUser?.id,
    };
    if (result.ok) {
      const label = procedureOutcomeLabel(path);
      logger.info(
        {
          ...fields,
          status: "ok",
          process_step: label,
          ...resultFacts(result.data),
        },
        label,
      );
    } else if (result.error.code === "INTERNAL_SERVER_ERROR") {
      const refused = databaseRefusal(result.error, fields);
      if (refused) return { ...result, error: refused };
      reportError(result.error.cause ?? result.error, { procedure: path, service: "web" });
    } else
      logger.warn(
        {
          ...fields,
          ...safeError(result.error.cause ?? result.error),
          status: "error",
          error_code: result.error.code,
        },
        "Operation rejected",
      );
    return result;
  } catch (error) {
    logger.error(
      {
        request_id: ctx.requestId,
        user_id: ctx.staffUser?.id,
        resource: path,
        operation: httpOperation(type),
        procedure: path,
        procedure_type: type,
        duration_ms: Math.round(performance.now() - started),
        ...safeError(error),
      },
      "Unexpected failure while processing operation",
    );
    throw error;
  }
});

/**
 * The client boundary, under every procedure of the router because every builder below starts
 * here. Only the web application (`app`) reaches procedures. Any other client (`chat`, `cli`) is
 * refused with FORBIDDEN before authentication, input parsing or the handler, so code that wrongly
 * obtained a router caller with a chat context reads nothing. The one exception is the catalog's
 * own read context (`catalog/read-context.ts`): it keeps the person and their client scope, and it
 * reaches queries only, never a mutation.
 */
const clientBoundary = trpc.middleware(({ ctx, type, next }) => {
  if (isCatalogReadContext(ctx)) {
    if (type !== "query") throw new TRPCError({ code: "FORBIDDEN" });
    return next();
  }
  if ((ctx.client ?? "app") !== "app") throw new TRPCError({ code: "FORBIDDEN" });
  return next();
});

/** Open to anyone; no session required. */
export const publicProcedure = trpc.procedure.use(timingMiddleware).use(clientBoundary);

/**
 * Authenticated + enabled-staff gate. Rejects unless `ctx.staffUser` resolved, then
 * narrows it to non-null. Base for the role gates below.
 */
const enforceStaffAuth = trpc.middleware(({ ctx, next }) => {
  if (ctx.staffUser === null) {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }

  return next({ ctx: { staffUser: ctx.staffUser } });
});

/** Any authenticated, enabled staff member; no role restriction. */
export const protectedProcedure = publicProcedure.use(enforceStaffAuth);

/*
 * Role gates. Each chains onto `protectedProcedure`, so `ctx.staffUser` is already non-null, and
 * each rejects with FORBIDDEN (HTTP 403). Who is an administrative profile and who holds a
 * capability is decided in `@lazuli/auth/capabilities`, never here.
 */

/**
 * Administrative operations, open to every administrative profile. A procedure that is wholly
 * of one of the separated data classes uses {@link capabilityProcedure} instead.
 */
export const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!isAdministrator(ctx.staffUser)) {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
  return next();
});

/**
 * An administrative procedure whose whole result or effect belongs to the data classes named:
 * the caller must hold every one of them. The check runs before input parsing.
 */
export function capabilityProcedure(
  ...capabilities: [Capability, ...Capability[]]
): typeof adminProcedure {
  return adminProcedure.use(({ ctx, next }) => {
    assertCapability(ctx.staffUser, ...capabilities);
    return next();
  });
}

/**
 * TEACHER-only procedures, e.g. the teacher home. Administrative profiles are intentionally
 * denied here: they reach the same area through their own procedures. A teacher's own metrics
 * are scope, not capability, so nothing here is capability-gated.
 */
export const teacherProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.staffUser.role !== "TEACHER") {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
  return next();
});

export const systemAdminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.staffUser.role !== "SYSTEM_ADMIN") {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
  return next();
});

/**
 * Shared routers open to administrative profiles and TEACHER. Teacher access is narrowed to
 * owned resources in-resolver (`assertResourceScope`, `reachesAll`); administrative profiles
 * have full access.
 */
export const staffProcedure = protectedProcedure.use(({ ctx, next }) => {
  // Refuses any role that is neither administrative nor TEACHER.
  resourceScope(ctx.staffUser);
  return next();
});

function httpOperation(type: string): "GET" | "POST" {
  return type === "query" ? "GET" : "POST";
}

function resultFacts(data: Parameters<typeof safeError>[0]): { facts?: { items: number } } {
  return Array.isArray(data) ? { facts: { items: data.length } } : {};
}

function transactionTimeout(
  error: TRPCError,
  fields: Record<string, string | number | undefined>,
): TRPCError {
  logger.warn(
    { ...fields, status: "error", error_code: "TIMEOUT", error_cause_code: "P2028" },
    "Database transaction exceeded its time limit",
  );
  return new TRPCError({
    code: "TIMEOUT",
    message: "O banco excedeu o tempo para concluir a operação. Tente novamente.",
    cause: error.cause,
  });
}

/** What the database cut short on its own account is said as such, not as a failure of ours. */
function databaseRefusal(
  error: TRPCError,
  fields: Record<string, string | number | undefined>,
): TRPCError | null {
  if (isTransactionExpiry(error.cause)) return transactionTimeout(error, fields);
  return isDeadlock(error.cause) ? savedMeanwhile(error, fields) : null;
}

/** Two people saved the same thing at once and the database let only one of them go on. */
function savedMeanwhile(
  error: TRPCError,
  fields: Record<string, string | number | undefined>,
): TRPCError {
  logger.warn(
    { ...fields, status: "error", error_code: "CONFLICT", error_cause_code: "40P01" },
    "Database transaction gave way to another one",
  );
  return new TRPCError({
    code: "CONFLICT",
    message:
      "Outra pessoa salvou ao mesmo tempo. Nada foi salvo; confira como ficou e tente de novo.",
    cause: error.cause,
  });
}

function isDeadlock(cause: TRPCError["cause"]): boolean {
  return (
    cause instanceof Error &&
    (("code" in cause && cause.code === "P2034") || /deadlock detected/iu.test(cause.message))
  );
}

function isTransactionExpiry(cause: TRPCError["cause"]): boolean {
  return (
    cause instanceof Error &&
    "code" in cause &&
    cause.code === "P2028" &&
    /expired transaction|transaction[^\n]*timed out/i.test(cause.message)
  );
}
