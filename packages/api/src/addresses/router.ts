import { TRPCError } from "@trpc/server";
import { z } from "@lazuli/validators";
import {
  searchAddresses,
  googleMapsEnabled,
  resolveAddress,
  resolveAddressLocation,
} from "@lazuli/integrations/address-search";
import { createServiceLogger, logDevelopmentProcess } from "@lazuli/logging";
import { adminProcedure, router } from "../trpc/init.js";
import { localAddressProfile } from "./config.js";
import { addressLookupError } from "./lookup-error.js";
import type { Context } from "../trpc/context.js";

const MIN_QUERY_LENGTH = 3;
const MAX_QUERY_LENGTH = 200;
const MAX_PLACE_ID_LENGTH = 500;
const logger = createServiceLogger("web");

async function lookup<T>(options: {
  context: Context;
  resource: "addresses.search" | "addresses.resolve" | "addresses.location";
  start: string;
  complete: string;
  action: () => Promise<T>;
  facts: (result: T) => Record<string, number | boolean>;
}): Promise<T> {
  const started = performance.now();
  const common = {
    requestId: options.context.requestId,
    userId: options.context.staffUser?.id,
    resource: options.resource,
    operation: "API" as const,
  };
  logDevelopmentProcess(logger, { ...common, step: options.start });
  try {
    const result = await options.action();
    logDevelopmentProcess(logger, {
      ...common,
      step: options.complete,
      durationMs: Math.round(performance.now() - started),
      facts: options.facts(result),
    });
    return result;
  } catch (error) {
    const failure = addressLookupError(error, localAddressProfile);
    logger.error(
      {
        request_id: options.context.requestId,
        user_id: options.context.staffUser?.id,
        resource: options.resource,
        operation: "API",
        duration_ms: Math.round(performance.now() - started),
        status: "error",
        ...failure.details,
        diagnostic_state: {
          integration: googleMapsEnabled() ? "Google Maps" : "Amazon Location Places",
          operation: options.resource,
        },
      },
      failure.message,
    );
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message:
        "A busca por endereços está indisponível. Preencha os campos manualmente ou tente novamente.",
      cause: error,
    });
  }
}

export const addressesRouter = router({
  location: adminProcedure
    .input(z.object({ placeId: z.string().min(1).max(MAX_PLACE_ID_LENGTH) }).strict())
    .mutation(({ ctx, input }) =>
      lookup({
        context: ctx,
        resource: "addresses.location",
        start: "Resolving school address coordinates",
        complete: "School address coordinates resolved",
        action: () => resolveAddressLocation(input.placeId),
        facts: () => ({ location_found: true }),
      }),
    ),
  search: adminProcedure
    .input(
      z.object({ query: z.string().trim().min(MIN_QUERY_LENGTH).max(MAX_QUERY_LENGTH) }).strict(),
    )
    .query(({ ctx, input }) =>
      lookup({
        context: ctx,
        resource: "addresses.search",
        start: "Searching for address suggestions",
        complete: "Address suggestions received",
        action: () => searchAddresses(input.query),
        facts: (result) => ({ suggestions: result.length }),
      }),
    ),
  resolve: adminProcedure
    .input(
      z
        .object({
          placeId: z.string().min(1).max(MAX_PLACE_ID_LENGTH),
          label: z.string().trim().min(1).max(MAX_PLACE_ID_LENGTH).optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      lookup({
        context: ctx,
        resource: "addresses.resolve",
        start: "Resolving selected address details",
        complete: "Selected address resolved",
        action: () => resolveAddress(input.placeId, input.label),
        facts: (result) => ({
          street_found: Boolean(result.street),
          postal_code_found: Boolean(result.postalCode),
        }),
      }),
    ),
});
