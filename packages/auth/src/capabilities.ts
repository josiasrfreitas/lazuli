import type { StaffRole } from "./staff-access.js";

/**
 * The single source for what each staff profile may see. The API gates on it, and the web app
 * derives pages, navigation and controls from the same map.
 *
 * Only the data classes below are separated by profile. Everything else an administrative
 * profile reaches is decided by {@link isAdministrativeRole} alone. This module has no server
 * dependency, so client code imports it through `@lazuli/auth/capabilities`.
 */
export const CAPABILITIES = [
  /** Expenses, payable installments, supplier payments and their proofs. */
  "expenses",
  /** School-level billing: how much came in and is expected, analytics, totals, average ticket. */
  "revenue-totals",
  /** One payer's or student's contracts, receivables, ledger, overdue state and payment proofs. */
  "contracts-receivables",
  /** Collaborator and teacher registration data, and administering those records. */
  "staff-records",
  /** Any metric that exposes or ranks an individual teacher. A teacher's own view is scope. */
  "teacher-performance",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/**
 * A profile absent from a capability holds nothing of that class. TEACHER and the dormant
 * FINANCE role hold none: a teacher reaches their own metrics through teacher-only procedures.
 */
export const ROLE_CAPABILITIES: Readonly<Record<StaffRole, readonly Capability[]>> = {
  SYSTEM_ADMIN: CAPABILITIES,
  ADMIN: CAPABILITIES,
  COORDINATOR: ["contracts-receivables"],
  SECRETARY: [],
  TEACHER: [],
  FINANCE: [],
};

/** Profiles that reach the administrative area. Sign-in is decided separately, in `staff-access.ts`. */
export const ADMINISTRATIVE_ROLES: readonly StaffRole[] = [
  "SYSTEM_ADMIN",
  "ADMIN",
  "COORDINATOR",
  "SECRETARY",
];

/** Whether `role` holds `capability`. An unknown role holds nothing. */
export function hasCapability(role: StaffRole, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role]?.includes(capability) ?? false;
}

/** Whether `role` holds every one of `capabilities`. */
export function hasCapabilities(role: StaffRole, capabilities: readonly Capability[]): boolean {
  return capabilities.every((capability) => hasCapability(role, capability));
}

/** Whether `role` is an administrative profile. An unknown or dormant role is not. */
export function isAdministrativeRole(role: StaffRole): boolean {
  return ADMINISTRATIVE_ROLES.includes(role);
}
