import { TRPCError } from "@trpc/server";

import { setErrorReporter } from "@lazuli/logging";
import type { Context, StaffUser } from "@lazuli/api";

/*
 * Probes shared by the client-boundary and catalog tests. The stand-in database rejects when
 * awaited, so a call ends either refused by a gate or "reached the database": past every gate.
 */

export const databaseReached = new Error("The stand-in database was reached.");

/** Any property or call yields the same object, and awaiting it rejects with `databaseReached`. */
export const unreachableDatabase: Context["db"] = new Proxy<Context["db"]>(
  function standIn(): void {} as never,
  {
    get: (_target, property) =>
      property === "then"
        ? (...handlers: Parameters<Promise<never>["then"]>) =>
            Promise.reject(databaseReached).then(...handlers)
        : unreachableDatabase,
    apply: () => unreachableDatabase,
  },
);

export type StaffRole = StaffUser["role"];
export const PROFILES = [
  "ANON",
  "SYSTEM_ADMIN",
  "ADMIN",
  "COORDINATOR",
  "SECRETARY",
  "TEACHER",
] as const;
export type Profile = (typeof PROFILES)[number];

export function staff(role: StaffRole): StaffUser {
  return {
    id: "00000000-0000-0000-0000-0000000000c9",
    name: "Sonda do Catálogo",
    email: "catalogo@example.com",
    role,
    roles: [role],
    isEnabled: true,
  };
}

export function identity(profile: Profile): StaffUser | null {
  return profile === "ANON" ? null : staff(profile);
}

export type Outcome =
  | "returned"
  | "rejected the input"
  | "reached the database"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | `unexpected ${string}`;

export function failureOutcome(error: Error): Outcome {
  if (!(error instanceof TRPCError)) return `unexpected ${String(error)}`;
  if (error.code === "UNAUTHORIZED" || error.code === "FORBIDDEN") return error.code;
  if (error.code === "BAD_REQUEST") return "rejected the input";
  if (error.code === "INTERNAL_SERVER_ERROR" && error.cause === databaseReached)
    return "reached the database";
  return `unexpected ${error.code}: ${error.message}`;
}

export function isRefusal(outcome: Outcome): boolean {
  return outcome === "UNAUTHORIZED" || outcome === "FORBIDDEN";
}

/** Observe the server-side cause independently of the sanitized catalog response. */
export async function captureCatalogRead<T>(
  read: () => Promise<T>,
): Promise<{ result: T; errors: Error[] }> {
  const errors: Error[] = [];
  setErrorReporter((error) => errors.push(error));
  try {
    return { result: await read(), errors };
  } finally {
    setErrorReporter(undefined);
  }
}
