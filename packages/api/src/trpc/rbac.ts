import { TRPCError } from "@trpc/server";

import {
  hasCapabilitiesThrough,
  isAdministrativeRole,
  type Capability,
} from "@lazuli/auth/capabilities";

import type { StaffUser } from "./context.js";

/*
 * Every authorization decision in the API reads the profile map in `@lazuli/auth/capabilities`
 * through the functions below. Each check names who is admitted, so a role that is unknown or
 * dormant is refused instead of inheriting administrator reach.
 *
 * A capability is held when the person holds it and the client the identity acts through carries
 * it (`staffUser.client`, absent for the web application). So a read the catalog makes for the
 * chat is refused here for staff records even when the person is an administrator.
 */

type Actor = Pick<StaffUser, "role" | "client">;

/** Whether the caller is one of the administrative profiles. */
export function isAdministrator(staffUser: Actor): boolean {
  return isAdministrativeRole(staffUser.role);
}

/** Whether the caller holds every capability named. */
export function holdsCapability(staffUser: Actor, ...capabilities: Capability[]): boolean {
  return hasCapabilitiesThrough(staffUser.role, {
    client: staffUser.client ?? "app",
    capabilities,
  });
}

/**
 * Refuses with FORBIDDEN (HTTP 403) unless the caller holds every capability named. Procedures
 * that are wholly of a data class use `capabilityProcedure` instead; this is for the handler
 * that assembles a sensitive part next to data every administrative profile keeps.
 */
export function assertCapability(staffUser: Actor, ...capabilities: Capability[]): void {
  if (!holdsCapability(staffUser, ...capabilities)) {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
}

/**
 * How far the caller of a shared procedure reaches: an administrative profile reaches every
 * resource, a teacher only what they own. Any other role is refused with FORBIDDEN.
 */
export function resourceScope(staffUser: Actor): "all" | "own" {
  if (isAdministrator(staffUser)) return "all";
  if (staffUser.role === "TEACHER") return "own";
  throw new TRPCError({ code: "FORBIDDEN" });
}

/** Administrative profiles: no ownership restriction. Refuses a role that is neither. */
export function reachesAll(staffUser: Actor): boolean {
  return resourceScope(staffUser) === "all";
}

/** A teacher, who is limited to what they own. Refuses a role that is neither. */
export function reachesOwnOnly(staffUser: Actor): boolean {
  return resourceScope(staffUser) === "own";
}

/**
 * Teacher resource-scope guard. Call inside a shared-router resolver after loading the owning
 * resource. An administrative profile has full access; a TEACHER may only touch resources owned
 * by their dated usual-teacher responsibility. Every other case rejects with FORBIDDEN.
 */
export function assertResourceScope(
  staffUser: StaffUser,
  resource: { teacherId: string | null },
): void {
  if (reachesAll(staffUser) || resource.teacherId === staffUser.id) {
    return;
  }
  throw new TRPCError({ code: "FORBIDDEN" });
}
